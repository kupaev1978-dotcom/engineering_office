/**
 * Шаблоны документов под требования конкретного заказчика:
 * реквизиты и договор, дополнительные формулировки и состав блоков
 * в актах, протоколах испытаний и отчёте за смену.
 */

export interface CustomerDocFields {
  /** Таблица представителей участников строительства в акте. */
  actRepresentatives: boolean;
  /** Реквизиты заказчика и договор в акте. */
  actCustomerRequisites: boolean;
  /** Таблица «Контроль подписания акта сторонами». */
  actSigningControl: boolean;
  /** Блок подписей представителей сторон. */
  actSignatures: boolean;
  /** Приложение с фотофиксацией в акте. */
  actPhotos: boolean;
  /** Реквизиты заказчика и договор в протоколе испытаний. */
  testCustomerRequisites: boolean;
  /** Раздел «Допущения и предупреждения» в протоколе испытаний. */
  testWarnings: boolean;
  /** Реквизиты заказчика и договор в отчёте за смену. */
  shiftCustomerRequisites: boolean;
  /** Блок подписей прораба и стройконтроля в отчёте за смену. */
  shiftSignatures: boolean;
}

export const DEFAULT_CUSTOMER_DOC_FIELDS: CustomerDocFields = {
  actRepresentatives: true,
  actCustomerRequisites: true,
  actSigningControl: true,
  actSignatures: true,
  actPhotos: true,
  testCustomerRequisites: true,
  testWarnings: true,
  shiftCustomerRequisites: true,
  shiftSignatures: true,
};

export interface CustomerDocTemplate {
  /** Наименование технического заказчика / службы заказчика. */
  customerName: string;
  /** Дополнительные реквизиты заказчика: адрес, ИНН/ОГРН, контакты. */
  customerDetails: string;
  /** Договор / шифр объекта, указываемый в документах. */
  contractRef: string;
  /** Обязательная вводная строка (шапка) документов. */
  headerNote: string;
  /** Дополнительная формулировка для актов освидетельствования. */
  actWording: string;
  /** Дополнительная формулировка для протоколов испытаний. */
  testWording: string;
  /** Дополнительная формулировка для отчёта за смену. */
  shiftWording: string;
  /** Нормативная ссылка по умолчанию для новых актов (пусто — из шаблона формы). */
  defaultNormRef: string;
  /** Префикс номера акта (например, код объекта или «АОСР-»). */
  actNumberPrefix: string;
  /** Состав полей и блоков документов. */
  fields: CustomerDocFields;
}

export const DEFAULT_CUSTOMER_DOC_TEMPLATE: CustomerDocTemplate = {
  customerName: '',
  customerDetails: '',
  contractRef: '',
  headerNote: '',
  actWording: '',
  testWording: '',
  shiftWording: '',
  defaultNormRef: '',
  actNumberPrefix: '',
  fields: { ...DEFAULT_CUSTOMER_DOC_FIELDS },
};

export type CustomerDocTemplateInput = Partial<Omit<CustomerDocTemplate, 'fields'>> & {
  fields?: Partial<CustomerDocFields>;
};

function cleanText(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

/** Приводит сохранённый шаблон к полному виду с типовыми значениями для незаполненных полей. */
export function normalizeCustomerDocTemplate(value: CustomerDocTemplateInput | null | undefined): CustomerDocTemplate {
  const source = value ?? {};
  const fields = (source.fields ?? {}) as Partial<CustomerDocFields>;
  return {
    customerName: cleanText(source.customerName, 200),
    customerDetails: cleanText(source.customerDetails, 500),
    contractRef: cleanText(source.contractRef, 200),
    headerNote: cleanText(source.headerNote, 300),
    actWording: cleanText(source.actWording, 4000),
    testWording: cleanText(source.testWording, 4000),
    shiftWording: cleanText(source.shiftWording, 4000),
    defaultNormRef: cleanText(source.defaultNormRef, 400),
    actNumberPrefix: cleanText(source.actNumberPrefix, 30),
    fields: {
      actRepresentatives: fields.actRepresentatives !== false,
      actCustomerRequisites: fields.actCustomerRequisites !== false,
      actSigningControl: fields.actSigningControl !== false,
      actSignatures: fields.actSignatures !== false,
      actPhotos: fields.actPhotos !== false,
      testCustomerRequisites: fields.testCustomerRequisites !== false,
      testWarnings: fields.testWarnings !== false,
      shiftCustomerRequisites: fields.shiftCustomerRequisites !== false,
      shiftSignatures: fields.shiftSignatures !== false,
    },
  };
}

/** Нормализует непосредственно переданный шаблон (без обёртки реквизитов участников). */
export function resolveDocTemplate(template: CustomerDocTemplateInput | null | undefined): CustomerDocTemplate {
  return normalizeCustomerDocTemplate(template ?? null);
}

/** Возвращает шаблон документов из реквизитов участников проекта (или типовой, если он не задан). */
export function resolveCustomerDocTemplate(
  source: { docTemplate?: CustomerDocTemplateInput | null } | null | undefined,
): CustomerDocTemplate {
  return normalizeCustomerDocTemplate(source?.docTemplate ?? null);
}

/** Настроен ли шаблон под требования заказчика (заполнены реквизиты, формулировки или изменён состав полей). */
export function isCustomerDocTemplateConfigured(template: CustomerDocTemplate | null | undefined): boolean {
  const t = normalizeCustomerDocTemplate(template);
  if (t.customerName || t.customerDetails || t.contractRef || t.headerNote) return true;
  if (t.actWording || t.testWording || t.shiftWording || t.defaultNormRef || t.actNumberPrefix) return true;
  return (Object.keys(DEFAULT_CUSTOMER_DOC_FIELDS) as Array<keyof CustomerDocFields>)
    .some(key => t.fields[key] !== DEFAULT_CUSTOMER_DOC_FIELDS[key]);
}

export function validateCustomerDocTemplate(template: CustomerDocTemplate): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (template.customerName.length > 200) errors.push('Наименование заказчика не должно превышать 200 символов.');
  if (template.customerDetails.length > 500) errors.push('Реквизиты заказчика не должны превышать 500 символов.');
  if (template.contractRef.length > 200) errors.push('Договор / шифр объекта не должен превышать 200 символов.');
  if (template.headerNote.length > 300) errors.push('Вводная строка документов не должна превышать 300 символов.');
  if (template.actWording.length > 4000 || template.testWording.length > 4000 || template.shiftWording.length > 4000) {
    errors.push('Дополнительная формулировка не должна превышать 4000 символов.');
  }
  if (template.actNumberPrefix.length > 30) errors.push('Префикс номера акта не должен превышать 30 символов.');
  return { valid: errors.length === 0, errors };
}

/** Реквизиты заказчика и договора для шапки документа (только заполненные поля). */
export function customerRequisiteFields(template: CustomerDocTemplate): Array<{ label: string; value: string }> {
  const fields: Array<{ label: string; value: string }> = [];
  const customer = [template.customerName, template.customerDetails].filter(Boolean).join(', ');
  if (customer) fields.push({ label: 'Заказчик (требования заказчика)', value: customer });
  if (template.contractRef) fields.push({ label: 'Договор / шифр объекта', value: template.contractRef });
  return fields;
}

/** Разбивает дополнительную формулировку на абзацы по строкам. */
export function splitWordingParagraphs(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
}
