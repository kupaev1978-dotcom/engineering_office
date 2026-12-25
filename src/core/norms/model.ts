export type NormDocumentType = 'SP' | 'GOST' | 'OTHER';
export type NormVerification = 'unverified' | 'verified' | 'superseded';
/** Статус документа по реестру-каталогу: действует, заменён или отменён. */
export type NormStatus = 'active' | 'superseded' | 'cancelled';
/** Изменение (поправка) к нормативному документу. */
export interface NormAmendment {
  number?: string;
  /** Дата утверждения изменения (ISO, ГГГГ-ММ-ДД). */
  date: string;
  /** Приказ/распоряжение, которым введено изменение. */
  order?: string;
  /** Дата вступления изменения в силу, если известна (ISO). */
  effectiveFrom?: string;
  /** Затронутые пункты/разделы, если известны. */
  clauses?: string;
  note?: string;
}
export interface NormDocument {
  id: string;
  type: NormDocumentType;
  designation: string;
  title: string;
  edition: string;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  verification: NormVerification;
  sourceUrl: string | null;
  notes: string;
  amendments?: string;
  copyVerifiedAt?: string | null;
  relatedDocIds?: string[];
  usedInModules?: string[];
  clauses?: string;
  createdAt: string;
  updatedAt: string;
  /** Статус документа по каталогу нормативной базы. */
  status?: NormStatus;
  /** Обозначение документа, заменившего этот. */
  supersededBy?: string;
  /** Структурированный перечень изменений. */
  amendmentsList?: NormAmendment[];
  /** Запись получена из встроенного каталога нормативной базы. */
  builtIn?: boolean;
  /** Дата актуальности данных каталога (ISO). */
  registryUpdatedAt?: string;
}
export interface NormativeProfile {
  id: string;
  name: string;
  description: string;
  jurisdiction: string;
  documentIds: string[];
  createdAt: string;
  updatedAt: string;
}
