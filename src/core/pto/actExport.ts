import {
  ACT_SIGNATORY_ROLE_LABELS,
  ACT_SIGNATORY_ROLES,
  getActSignatureSummary,
  getActTemplateMeta,
  isActPartySigned,
  type ExecutiveActRecord,
} from './acts';
import type { FieldAttachment } from './model';
import { evaluateGeodeticPoint, type GeodeticMeasurement } from './geodeticSurvey';
import { BATCH_STATUS_LABELS, type MaterialBatchRecord } from './workLogs';
import { buildDocx, buildXlsx, type DocxBlock } from '../../infrastructure/export/ooxml';
import { base64ToBytes } from '../../infrastructure/media/imageCompression';
import {
  customerRequisiteFields,
  resolveDocTemplate,
  splitWordingParagraphs,
  type CustomerDocTemplate,
} from './docTemplates';

function formatRuDate(iso: string): string {
  if (!iso) return '«___» __________ 20__ г.';
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: 'long', year: 'numeric' });
}

function workTermLabel(templateId: ExecutiveActRecord['templateId']): {
  subjectPrompt: string;
  nextPrompt: string;
  itemLabel5: string;
} {
  if (templateId === 'aook-344') {
    return {
      subjectPrompt: '1. К освидетельствованию предъявлены следующие ответственные конструкции',
      nextPrompt: '6. Разрешается производство последующих работ и нагружение конструкций',
      itemLabel5: '5. Даты: начала и окончания устройства / монтажа конструкций',
    };
  }
  if (templateId === 'aous-344') {
    return {
      subjectPrompt: '1. К освидетельствованию предъявлены следующие участки сетей инженерно-технического обеспечения',
      nextPrompt: '6. Разрешается производство последующих работ (засыпка, включение, отделка)',
      itemLabel5: '5. Даты: начала и окончания монтажа участка сетей',
    };
  }
  if (templateId === 'geo-sp126') {
    return {
      subjectPrompt: '1. К геодезическому освидетельствованию и приёмке предъявлены',
      nextPrompt: '6. Разрешается производство строительно-монтажных работ по закреплённым осям/отметкам',
      itemLabel5: '5. Даты проведения геодезических измерений',
    };
  }
  if (templateId === 'input-sp48') {
    return {
      subjectPrompt: '1. На входной контроль предъявлены следующие партии материалов, изделий, конструкций',
      nextPrompt: '6. Заключение о допуске материалов к применению в строительстве',
      itemLabel5: '5. Дата поступления и проведения входного контроля',
    };
  }
  return {
    subjectPrompt: '1. К освидетельствованию предъявлены следующие скрытые работы',
    nextPrompt: '6. Разрешается производство последующих работ',
    itemLabel5: '5. Даты: начала и окончания выполнения скрытых работ',
  };
}

/** Генерирует официальный бланк акта СП / РД в формате Microsoft Word (.docx) с фотофиксацией. */
export function buildActDocx(
  act: ExecutiveActRecord,
  photos: readonly FieldAttachment[] = [],
  docTemplate?: CustomerDocTemplate | null,
): Blob {
  const meta = getActTemplateMeta(act.templateId);
  const terms = workTermLabel(act.templateId);
  const signatureSummary = getActSignatureSummary(act);
  const docTpl = resolveDocTemplate(docTemplate);
  const reqFields = docTpl.fields.actCustomerRequisites ? customerRequisiteFields(docTpl) : [];
  const actWording = splitWordingParagraphs(docTpl.actWording);
  const signingOrder = splitWordingParagraphs(docTpl.signingOrder);

  const blocks: DocxBlock[] = [
    ...(docTpl.headerNote
      ? [{ kind: 'paragraph' as const, text: docTpl.headerNote, align: 'center' as const, bold: true, small: true }]
      : []),
    { kind: 'paragraph', text: meta.appendixLabel, align: 'right', small: true },
    { kind: 'title', text: `${meta.fullTitle} № ${act.actNumber}`, subtitle: meta.normativeTitle },
    { kind: 'paragraph', text: `Дата составления: ${formatRuDate(act.actDate)}`, align: 'right', bold: true },

    { kind: 'field', label: 'Объект капитального строительства (наименование, почтовый или строительный адрес)', value: act.objectName },
    ...reqFields.map(req => ({ kind: 'field' as const, label: req.label, value: req.value })),
    { kind: 'field', label: 'Застройщик / технический заказчик (наименование, ОГРН, ИНН, адрес / ф.и.о.)', value: act.developerOrg },
    { kind: 'field', label: 'Лицо, осуществляющее строительство (генподрядчик: наименование, ОГРН, ИНН, СРО)', value: act.contractorOrg },
    { kind: 'field', label: 'Лицо, осуществляющее подготовку проектной документации (наименование, ОГРН, ИНН)', value: act.designerOrg },
    { kind: 'field', label: 'Лицо, выполнившее работы, подлежащие освидетельствованию (если субподрядчик)', value: act.subcontractorOrg || 'Выполнено силами генподрядчика' },

    ...(docTpl.fields.actRepresentatives
      ? [
        { kind: 'heading' as const, text: 'Представители участников строительства', level: 2 as const },
        {
          kind: 'table' as const,
          headers: ['Роль участника', 'Должность, Ф.И.О.', 'Документ о полномочиях (приказ / НРС / СРО)'],
          colWidthsPct: [32, 34, 34],
          rows: [
            ['Представитель застройщика / техн. заказчика', act.repDeveloper || '—', act.repDeveloperBasis || '—'],
            ['Представитель лица, осуществляющего строительство', act.repContractor || '—', act.repContractorBasis || '—'],
            ['Представитель по вопросам строительного контроля подрядчика', act.repContractorQuality || '—', act.repContractorQualityBasis || '—'],
            ['Представитель проектной организации (авторский надзор)', act.repDesigner || 'Не привлекался / по приказу', act.repDesignerBasis || '—'],
            ['Представитель лица, выполнившего работы', act.repSubcontractor || act.repContractor || '—', act.repSubcontractorBasis || act.repContractorBasis || '—'],
          ],
        },
      ]
      : []),

    { kind: 'heading', text: 'Результаты освидетельствования', level: 2 },
    { kind: 'field', label: terms.subjectPrompt, value: `${act.workDescription}${act.locationAxis ? ` (место выполнения: ${act.locationAxis})` : ''}` },
    { kind: 'field', label: '2. Работы выполнены по проектной документации (номер, листы, изменения, разработчик)', value: act.projectDocsRef },
    { kind: 'field', label: '3. При выполнении работ применены материалы, изделия, конструкции и документы о качестве (паспорта, сертификаты)', value: act.materialsAndCerts },
    { kind: 'field', label: '4. Предъявлены документы, подтверждающие соответствие (исполнительные схемы, протоколы испытаний, замеры)', value: act.testingAndSurveys },
    { kind: 'field', label: terms.itemLabel5, value: `начало: ${formatRuDate(act.startDate)}   —   окончание: ${formatRuDate(act.endDate)}` },
    { kind: 'field', label: '5а. Работы выполнены в соответствии с требованиями технических регламентов, СП и проектной документации', value: act.normComplianceRef || meta.defaultNormRef },
    { kind: 'field', label: terms.nextPrompt, value: act.nextWorkAllowed || 'Разрешается производство последующих работ по графику' },
    { kind: 'field', label: '7. Дополнительные сведения и перечень приложений к акту', value: act.attachmentsNote || (photos.length ? `Фотофиксация (${photos.length} шт.) прилагается.` : 'Исполнительная схема, паспорта качества.') },

    ...(actWording.length > 0
      ? [
        { kind: 'heading' as const, text: 'Дополнительные требования заказчика', level: 2 as const },
        ...actWording.map(text => ({ kind: 'paragraph' as const, text })),
      ]
      : []),

    ...(signingOrder.length > 0
      ? [
        { kind: 'heading' as const, text: 'Порядок подписания и согласования', level: 2 as const },
        ...signingOrder.map(text => ({ kind: 'paragraph' as const, text })),
      ]
      : []),

    ...(docTpl.fields.actSigningControl
      ? [
        {
          kind: 'paragraph' as const,
          text: `Акт составлен в ${act.copiesCount} экземплярах. Статус подписания: ${signatureSummary.allSigned ? 'подписано всеми сторонами' : `не подписано сторон — ${signatureSummary.missingRoles.length}`}.`,
          small: true,
          italic: true,
        },
        {
          kind: 'field' as const,
          label: 'Статус подписания сторон',
          value: signatureSummary.allSigned
            ? 'Подписано всеми сторонами'
            : `Ждут подписи: ${signatureSummary.missingRoles.length}${signatureSummary.missingLabel ? ` · ${signatureSummary.missingLabel}` : ''}`,
        },
        { kind: 'heading' as const, text: 'Контроль подписания акта сторонами', level: 2 as const },
        {
          kind: 'table' as const,
          headers: ['Сторона', 'Подпись', 'Дата подписания', 'Оригинал получен', 'Должность, Ф.И.О.'],
          colWidthsPct: [28, 15, 17, 14, 26],
          rows: ACT_SIGNATORY_ROLES.map(role => {
            const signature = signatureSummary.signatures[role];
            const signed = isActPartySigned(signature);
            return [
              ACT_SIGNATORY_ROLE_LABELS[role],
              signed ? 'Подписано' : 'Не подписано',
              signature.signedDate ? formatRuDate(signature.signedDate) : '—',
              signed ? (signature.originalReceived ? 'Да' : 'Нет') : '—',
              signature.signer || '—',
            ];
          }),
        },
      ]
      : []),

    ...(docTpl.fields.actSignatures
      ? [
        { kind: 'heading' as const, text: 'Подписи представителей сторон', level: 2 as const },
        {
          kind: 'signatures' as const,
          items: ACT_SIGNATORY_ROLES.map(role => {
            const signature = signatureSummary.signatures[role];
            const signed = isActPartySigned(signature);
            return {
              role: `${ACT_SIGNATORY_ROLE_LABELS[role]}${signed
                ? ` — подписано ${formatRuDate(signature.signedDate ?? '')}, оригинал ${signature.originalReceived ? 'получен' : 'не получен'}`
                : ' — не подписано'}`,
              signer: signature.signer || '—',
              basis: signature.basis || '—',
            };
          }),
        },
      ]
      : []),
  ];

  const imagePhotos = photos.filter(p => p.mimeType.startsWith('image/'));
  if (docTpl.fields.actPhotos && imagePhotos.length > 0) {
    blocks.push({ kind: 'heading', text: 'Приложение: фотофиксация освидетельствования', level: 2 });
    for (const ph of imagePhotos) {
      try {
        const mimeType = ph.mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
        blocks.push({
          kind: 'image',
          bytes: base64ToBytes(ph.dataBase64),
          mimeType,
          caption: `${ph.fileName} (SHA-256: ${ph.sha256.slice(0, 12)}…)`,
          widthMm: 120,
          heightMm: 82,
        });
      } catch {
        blocks.push({ kind: 'paragraph', text: `[Изображение ${ph.fileName} недоступно для встраивания]`, small: true });
      }
    }
  }

  return buildDocx({ blocks });
}

/** Генерирует бланк акта СП / РД в формате Microsoft Excel (.xlsx) с листом приложений. */
export function buildActXlsx(
  act: ExecutiveActRecord,
  options?: {
    materialsList?: readonly MaterialBatchRecord[];
    geodeticList?: readonly GeodeticMeasurement[];
    docTemplate?: CustomerDocTemplate | null;
  },
): Blob {
  const meta = getActTemplateMeta(act.templateId);
  const terms = workTermLabel(act.templateId);
  const signatureSummary = getActSignatureSummary(act);
  const docTpl = resolveDocTemplate(options?.docTemplate);
  const reqFields = docTpl.fields.actCustomerRequisites ? customerRequisiteFields(docTpl) : [];
  const actWording = splitWordingParagraphs(docTpl.actWording);
  const signingOrder = splitWordingParagraphs(docTpl.signingOrder);

  const mainRows: Array<Array<string | number | { value: string | number; style?: 'banner' | 'header' | 'text' | 'number' | 'pass' | 'warn' }>> = [
    [{ value: `${meta.fullTitle} № ${act.actNumber}`, style: 'banner' }, { value: '', style: 'banner' }, { value: '', style: 'banner' }],
    [{ value: meta.normativeTitle, style: 'text' }, { value: meta.appendixLabel, style: 'text' }, { value: `Дата: ${act.actDate}`, style: 'header' }],
    [{ value: 'Раздел / графа бланка', style: 'header' }, { value: 'Содержание / реквизиты', style: 'header' }, { value: 'Основание / примечание', style: 'header' }],
    ...(docTpl.headerNote
      ? [[{ value: docTpl.headerNote, style: 'text' as const }, { value: '', style: 'text' as const }, { value: '', style: 'text' as const }]]
      : []),
    ...reqFields.map(req => [req.label, req.value, 'Требование заказчика']),
    ['Объект капитального строительства', act.objectName || '—', act.locationAxis || '—'],
    ['Застройщик / технический заказчик', act.developerOrg || '—', `${act.repDeveloper} (${act.repDeveloperBasis})`],
    ['Лицо, осуществляющее строительство', act.contractorOrg || '—', `${act.repContractor} (${act.repContractorBasis})`],
    ['Стройконтроль лица, осуществляющего строительство', act.contractorOrg || '—', `${act.repContractorQuality} (${act.repContractorQualityBasis})`],
    ['Проектная организация', act.designerOrg || '—', `${act.repDesigner} (${act.repDesignerBasis})`],
    ['Лицо, выполнившее работы', act.subcontractorOrg || 'Силами генподрядчика', `${act.repSubcontractor} (${act.repSubcontractorBasis})`],
    [terms.subjectPrompt, act.workDescription, act.locationAxis || '—'],
    ['2. Проектная документация', act.projectDocsRef || '—', 'Рабочие чертежи'],
    ['3. Применённые материалы и сертификаты', act.materialsAndCerts || '—', 'Паспорта / ГОСТ'],
    ['4. Испытания, схемы, замеры', act.testingAndSurveys || '—', 'Протоколы / схемы'],
    [terms.itemLabel5, `${act.startDate || '—'} — ${act.endDate || '—'}`, `${act.copiesCount} экз.`],
    ['5а. Соответствие нормам (СП / ТР)', act.normComplianceRef || meta.defaultNormRef, { value: signatureSummary.allSigned ? 'Подписано всеми сторонами' : 'Ждут подписи', style: signatureSummary.allSigned ? 'pass' : 'warn' }],
    [terms.nextPrompt, act.nextWorkAllowed || 'Разрешается', 'Разрешение'],
    ['7. Приложения и доп. сведения', act.attachmentsNote || '—', `Фото: ${act.attachmentIds.length}`],
    ...(actWording.length > 0
      ? [[
        { value: 'Дополнительные требования заказчика', style: 'header' as const },
        actWording.join('\n'),
        docTpl.contractRef || '—',
      ]]
      : []),
    ...(signingOrder.length > 0
      ? [[
        { value: 'Порядок подписания и согласования', style: 'header' as const },
        signingOrder.join('\n'),
        docTpl.contractRef || '—',
      ]]
      : []),
    ...(docTpl.fields.actSigningControl
      ? [
        ['Статус подписания сторон', signatureSummary.allSigned ? 'Подписано всеми сторонами' : `Ждут подписи: ${signatureSummary.missingRoles.length}`, signatureSummary.missingLabel || 'Все стороны подписали'] as Array<string | number | { value: string | number; style?: 'banner' | 'header' | 'text' | 'number' | 'pass' | 'warn' }>,
        ...ACT_SIGNATORY_ROLES.map(role => {
          const signature = signatureSummary.signatures[role];
          const signed = isActPartySigned(signature);
          return [
            `Подпись: ${ACT_SIGNATORY_ROLE_LABELS[role]}`,
            signed ? `Подписано ${signature.signedDate ? formatRuDate(signature.signedDate) : ''}` : 'Не подписано',
            `${signature.signer || '—'}${signed ? (signature.originalReceived ? ' · оригинал получен' : ' · оригинал не получен') : ''}`,
          ];
        }),
      ]
      : []),
  ];

  const sheets = [
    {
      name: `${meta.shortName.slice(0, 20)} №${act.actNumber}`,
      colWidths: [34, 58, 36],
      merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 2 }],
      rows: mainRows,
    },
  ];

  const batches = options?.materialsList ?? [];
  const geos = options?.geodeticList ?? [];
  if (batches.length > 0 || geos.length > 0) {
    const extraRows: Array<Array<string | number | { value: string | number; style?: 'banner' | 'header' | 'text' | 'number' | 'pass' | 'warn' }>> = [];
    if (batches.length > 0) {
      extraRows.push([{ value: 'Реестр партий материалов и входного контроля', style: 'banner' }, '', '', '', '']);
      extraRows.push([
        { value: 'Материал', style: 'header' },
        { value: 'Партия / паспорт', style: 'header' },
        { value: 'Поставщик', style: 'header' },
        { value: 'Количество', style: 'header' },
        { value: 'Статус', style: 'header' },
      ]);
      for (const b of batches) {
        extraRows.push([
          b.materialName,
          `${b.batchNumber} / ${b.invoiceRef}`,
          b.supplier,
          b.quantity,
          { value: BATCH_STATUS_LABELS[b.status], style: b.status === 'accepted' ? 'pass' : b.status === 'rejected' ? 'warn' : 'text' },
        ]);
      }
      extraRows.push(['', '', '', '', '']);
    }
    if (geos.length > 0) {
      extraRows.push([{ value: 'Исполнительные геодезические замеры (СП 70)', style: 'banner' }, '', '', '', '']);
      extraRows.push([
        { value: 'Ось / точка', style: 'header' },
        { value: 'ΔX, мм', style: 'header' },
        { value: 'ΔY, мм', style: 'header' },
        { value: 'ΔH, мм', style: 'header' },
        { value: 'Оценка', style: 'header' },
      ]);
      for (const g of geos) {
        const ev = evaluateGeodeticPoint(g);
        extraRows.push([
          g.axisLabel,
          g.dxMm,
          g.dyMm,
          g.dhMm,
          { value: ev.passes ? 'В допуске' : 'Превышение', style: ev.passes ? 'pass' : 'warn' },
        ]);
      }
    }
    sheets.push({
      name: 'Приложения и контроль',
      colWidths: [34, 24, 26, 16, 22],
      merges: [],
      rows: extraRows,
    });
  }

  return buildXlsx(sheets);
}

function esc(v: string): string {
  return v.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}

export function buildActHtmlForPrint(
  act: ExecutiveActRecord,
  photos: readonly FieldAttachment[] = [],
  docTemplate?: CustomerDocTemplate | null,
): string {
  const meta = getActTemplateMeta(act.templateId);
  const terms = workTermLabel(act.templateId);
  const signatureSummary = getActSignatureSummary(act);
  const docTpl = resolveDocTemplate(docTemplate);
  const reqFields = docTpl.fields.actCustomerRequisites ? customerRequisiteFields(docTpl) : [];
  const actWording = splitWordingParagraphs(docTpl.actWording);
  const signingOrder = splitWordingParagraphs(docTpl.signingOrder);
  const headerNoteHtml = docTpl.headerNote
    ? `<div style="text-align:center;font-weight:700;font-size:9.5pt;margin-bottom:4px">${esc(docTpl.headerNote)}</div>`
    : '';
  const customerFieldsHtml = reqFields
    .map(req => `<div class="lbl">${esc(req.label)}</div><div class="line">${esc(req.value)}</div>`)
    .join('');
  const wordingHtml = (actWording.length > 0
    ? `<div class="lbl">Дополнительные требования заказчика</div><div class="line">${actWording.map(esc).join('<br/>')}</div>`
    : '') + (signingOrder.length > 0
    ? `<div class="lbl">Порядок подписания и согласования</div><div class="line">${signingOrder.map(esc).join('<br/>')}</div>`
    : '');
  const photoHtml = photos
    .filter(p => p.mimeType.startsWith('image/'))
    .map(p => `<div style="display:inline-block;margin:6px;text-align:center"><img src="data:${esc(p.mimeType)};base64,${p.dataBase64}" style="max-width:210px;max-height:150px;border:1px solid #888"/><div style="font-size:8pt">${esc(p.fileName)}</div></div>`)
    .join('');
  const photoBlockHtml = docTpl.fields.actPhotos && photoHtml
    ? `<div style="margin-top:10px"><div class="lbl">Фотофиксация</div>${photoHtml}</div>`
    : '';
  const signatureRows = ACT_SIGNATORY_ROLES.map(role => {
    const signature = signatureSummary.signatures[role];
    const signed = isActPartySigned(signature);
    return `<tr><td style="border:1px solid #444;padding:2px 4px">${esc(ACT_SIGNATORY_ROLE_LABELS[role])}</td><td style="border:1px solid #444;padding:2px 4px">${signed ? 'Подписано' : 'Не подписано'}</td><td style="border:1px solid #444;padding:2px 4px">${signature.signedDate ? esc(formatRuDate(signature.signedDate)) : '—'}</td><td style="border:1px solid #444;padding:2px 4px">${signed ? (signature.originalReceived ? 'Да' : 'Нет') : '—'}</td><td style="border:1px solid #444;padding:2px 4px">${esc(signature.signer || '—')}</td></tr>`;
  }).join('');
  const signatureBoxes = ACT_SIGNATORY_ROLES.map(role => {
    const signature = signatureSummary.signatures[role];
    const signed = isActPartySigned(signature);
    return `<div class="sig"><b style="display:block">${esc(ACT_SIGNATORY_ROLE_LABELS[role])}</b>${esc(signature.signer || '________________')}<br>${signed ? `Подписано ${esc(formatRuDate(signature.signedDate || ''))} · оригинал ${signature.originalReceived ? 'получен' : 'не получен'}` : 'Не подписано'}</div>`;
  }).join('');
  const controlBlockHtml = docTpl.fields.actSigningControl
    ? `<div class="sig-control"><div class="lbl">Контроль подписания сторон: ${signatureSummary.allSigned ? 'подписано всеми сторонами' : `не подписано сторон — ${signatureSummary.missingRoles.length}`}${signatureSummary.missingLabel ? ` · ${esc(signatureSummary.missingLabel)}` : ''}</div>`
      + `<table style="width:100%;border-collapse:collapse;margin-top:6px;font-size:8.5pt"><thead><tr><th style="border:1px solid #444;padding:2px 4px;text-align:left">Сторона</th><th style="border:1px solid #444;padding:2px 4px;text-align:left">Подпись</th><th style="border:1px solid #444;padding:2px 4px;text-align:left">Дата</th><th style="border:1px solid #444;padding:2px 4px;text-align:left">Оригинал</th><th style="border:1px solid #444;padding:2px 4px;text-align:left">Подписант</th></tr></thead><tbody>${signatureRows}</tbody></table></div>`
    : '';
  const signatureBlockHtml = `${controlBlockHtml}${docTpl.fields.actSignatures ? `<div class="sigs">${signatureBoxes}</div>` : ''}`;

  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${esc(meta.shortName)} № ${esc(act.actNumber)}</title><style>@page{size:A4;margin:14mm}body{font-family:"Times New Roman",serif;font-size:10.5pt;line-height:1.35;color:#111}.app{text-align:right;font-size:9pt;color:#444}h1{font-size:12.5pt;text-align:center;margin:4px 0 2px}h2{font-size:10pt;text-align:center;margin:0 0 10px;font-weight:normal;color:#333}.lbl{font-size:8.5pt;color:#444;margin-top:6px}.line{border-bottom:1px solid #000;min-height:17px;padding:1px 3px}.sigs{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:14px}.sig{border-top:1px solid #000;padding-top:3px;font-size:8.5pt;margin-top:26px}</style></head><body>${headerNoteHtml}<div class="app">${esc(meta.appendixLabel)}</div><h1>${esc(meta.fullTitle)} № ${esc(act.actNumber)}</h1><h2>${esc(meta.normativeTitle)} · Дата: ${esc(formatRuDate(act.actDate))}</h2><div class="lbl">Объект капитального строительства</div><div class="line">${esc(act.objectName || '—')}</div>${customerFieldsHtml}<div class="lbl">Застройщик / технический заказчик</div><div class="line">${esc(act.developerOrg || '—')} · Представитель: ${esc(act.repDeveloper || '—')} (${esc(act.repDeveloperBasis || '—')})</div><div class="lbl">Лицо, осуществляющее строительство (генподрядчик)</div><div class="line">${esc(act.contractorOrg || '—')} · Представитель: ${esc(act.repContractor || '—')} (${esc(act.repContractorBasis || '—')})</div><div class="lbl">Стройконтроль лица, осуществляющего строительство</div><div class="line">${esc(act.repContractorQuality || '—')} (${esc(act.repContractorQualityBasis || '—')})</div><div class="lbl">Лицо, осуществляющее подготовку проектной документации</div><div class="line">${esc(act.designerOrg || '—')} · ${esc(act.repDesigner || '—')}</div><div class="lbl">Лицо, выполнившее работы</div><div class="line">${esc(act.subcontractorOrg || 'Силами генподрядчика')} · ${esc(act.repSubcontractor || '—')}</div><div class="lbl">${esc(terms.subjectPrompt)}</div><div class="line"><b>${esc(act.workDescription)}</b>${act.locationAxis ? ` · Место: ${esc(act.locationAxis)}` : ''}</div><div class="lbl">2. Проектная документация</div><div class="line">${esc(act.projectDocsRef || '—')}</div><div class="lbl">3. Применённые материалы, паспорта и сертификаты</div><div class="line">${esc(act.materialsAndCerts || '—')}</div><div class="lbl">4. Исполнительные схемы, испытания и замеры</div><div class="line">${esc(act.testingAndSurveys || '—')}</div><div class="lbl">${esc(terms.itemLabel5)}</div><div class="line">с ${esc(formatRuDate(act.startDate))} по ${esc(formatRuDate(act.endDate))}</div><div class="lbl">5а. Соответствие требованиям ТР, СП и проектной документации</div><div class="line">${esc(act.normComplianceRef || meta.defaultNormRef)}</div><div class="lbl">${esc(terms.nextPrompt)}</div><div class="line">${esc(act.nextWorkAllowed || 'Разрешается')}</div><div class="lbl">7. Приложения и число экземпляров (${act.copiesCount} экз.)</div><div class="line">${esc(act.attachmentsNote || '—')}</div>${photoBlockHtml}${wordingHtml}${signatureBlockHtml}<script>window.onload=()=>window.print()<\/script></body></html>`;
}
