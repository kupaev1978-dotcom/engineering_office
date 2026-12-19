export type NormDocumentType = 'SP' | 'GOST' | 'OTHER';
export type NormVerification = 'unverified' | 'verified' | 'superseded';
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
