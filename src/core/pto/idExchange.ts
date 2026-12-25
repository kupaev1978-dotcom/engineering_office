import type { ConstructionElement, Project } from '../projects/model';
import {
  ACT_SIGNATORY_ROLES,
  getActSignatureSummary,
  getActTemplateMeta,
  validateExecutiveAct,
  type ActFormTemplateId,
  type ActPartySignatures,
  type ActSignatoryRole,
  type ExecutiveActRecord,
  type ProjectParticipantsTemplate,
} from './acts';
import {
  ACT_SIGNING_ACTION_LABELS,
  buildActSigningView,
  type ActSigningLogEntry,
  type ActSigningProcess,
} from './signing';
import { buildIdKit, ID_KIT_CATEGORY_LABELS, type IdKitModel } from './idKit';
import { buildJvkMinstroyXml, buildOjrMinstroyXml } from './minstroyXmlExport';
import type { ConcretePourLog } from './concreteMaturity';
import type { GeodeticMeasurement } from './geodeticSurvey';
import type { InstallLogEntry } from './installLog';
import type { FieldAttachment, FieldInspectionRecord, WeldingLogEntry, WorkVolumeItem } from './model';
import type { ConstructionNoticeRecord } from './notices';
import type { TestReportRecord } from './testReports';
import type { KokkInspectionRecord } from './ttkKokk';
import type { MaterialBatchRecord } from './workLogs';
import { parseDxfDocument } from '../geometry/editor/dxf';
import { readZip, createZip, utf8 } from '../../infrastructure/backup/zip';
import { buildPdfA, type PdfBlock } from '../../infrastructure/export/pdf';
import { base64ToBytes, bytesToBase64 } from '../../infrastructure/media/imageCompression';

export const ID_EXCHANGE_FORMAT_VERSION = '1.0';

const ACT_TEMPLATE_IDS: readonly ActFormTemplateId[] = ['aosr-344', 'aosr-rd11', 'aook-344', 'aous-344', 'geo-sp126', 'input-sp48'];
const ROLE_VALUES: readonly ActSignatoryRole[] = ['developer', 'contractor', 'contractorQuality', 'designer', 'subcontractor'];
const ACTION_VALUES = ['assigned', 'deadline', 'signed', 'returned', 'resubmitted'] as const;

function escXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function decodeXml(value: string): string {
  return String(value ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, '&');
}

function extractTagText(xml: string, tag: string): string {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`).exec(xml);
  return match ? decodeXml(match[1].trim()) : '';
}

function extractBlocks(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'g');
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) out.push(match[1]);
  return out;
}

function parseAttrs(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z_][A-Za-z0-9_:-]*)="([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(attrText)) !== null) attrs[match[1]] = decodeXml(match[2]);
  return attrs;
}

function extractEmptyTags(xml: string, tag: string): Array<Record<string, string>> {
  const re = new RegExp(`<${tag}\\b([^>]*?)\\/?>`, 'g');
  const out: Array<Record<string, string>> = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) out.push(parseAttrs(match[1]));
  return out;
}

function attrString(attrs: Record<string, string>, key: string): string {
  return attrs[key] ?? '';
}

function attrNumber(attrs: Record<string, string>, key: string, fallback = 0): number {
  const value = Number(attrs[key]);
  return Number.isFinite(value) ? value : fallback;
}

function attrBool(attrs: Record<string, string>, key: string): boolean {
  return attrs[key] === 'true' || attrs[key] === '1';
}

function attrsLine(pairs: Array<[string, unknown]>): string {
  return pairs
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => `${key}="${escXml(value)}"`)
    .join(' ');
}

function safeToken(value: string, fallback: string): string {
  return value.replace(/[^\p{L}\p{N}-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 40) || fallback;
}

/** SHA-256 (при отсутствии WebCrypto — детерминированный резервный хэш). */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes.slice().buffer);
    return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
  }
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i += 1) {
    a = Math.imul(a ^ bytes[i], 0x01000193) >>> 0;
    b = Math.imul(b ^ (bytes[i] + i), 0x85ebca6b) >>> 0;
  }
  return `${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`.repeat(2);
}

/* ------------------------------------------------------------------ */
/* Обмен актами (XML)                                                  */
/* ------------------------------------------------------------------ */

/** Полный XML-документ акта для обмена (включая подписи, ЭП и журнал маршрута). */
export function buildActExchangeXml(act: ExecutiveActRecord): string {
  const meta = getActTemplateMeta(act.templateId);
  const summary = getActSignatureSummary(act);
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<ExecutiveAct ${attrsLine([
      ['FormatVersion', ID_EXCHANGE_FORMAT_VERSION],
      ['TemplateName', meta.shortName],
      ['GeneratedAt', new Date().toISOString()],
    ])}>`,
    `  <Id>${escXml(act.id)}</Id>`,
    `  <ProjectId>${escXml(act.projectId)}</ProjectId>`,
    `  <ElementId>${escXml(act.elementId ?? '')}</ElementId>`,
    `  <TemplateId>${escXml(act.templateId)}</TemplateId>`,
    `  <ActNumber>${escXml(act.actNumber)}</ActNumber>`,
    `  <ActDate>${escXml(act.actDate)}</ActDate>`,
    `  <ObjectName>${escXml(act.objectName)}</ObjectName>`,
    `  <LocationAxis>${escXml(act.locationAxis)}</LocationAxis>`,
    `  <WorkDescription>${escXml(act.workDescription)}</WorkDescription>`,
    `  <ProjectDocsRef>${escXml(act.projectDocsRef)}</ProjectDocsRef>`,
    `  <MaterialsAndCerts>${escXml(act.materialsAndCerts)}</MaterialsAndCerts>`,
    `  <TestingAndSurveys>${escXml(act.testingAndSurveys)}</TestingAndSurveys>`,
    `  <StartDate>${escXml(act.startDate)}</StartDate>`,
    `  <EndDate>${escXml(act.endDate)}</EndDate>`,
    `  <NormComplianceRef>${escXml(act.normComplianceRef)}</NormComplianceRef>`,
    `  <NextWorkAllowed>${escXml(act.nextWorkAllowed)}</NextWorkAllowed>`,
    `  <AttachmentsNote>${escXml(act.attachmentsNote)}</AttachmentsNote>`,
    `  <CopiesCount>${act.copiesCount}</CopiesCount>`,
    `  <Status>${escXml(act.status)}</Status>`,
    `  <DeveloperOrg>${escXml(act.developerOrg)}</DeveloperOrg>`,
    `  <ContractorOrg>${escXml(act.contractorOrg)}</ContractorOrg>`,
    `  <SubcontractorOrg>${escXml(act.subcontractorOrg)}</SubcontractorOrg>`,
    `  <DesignerOrg>${escXml(act.designerOrg)}</DesignerOrg>`,
    `  <RepDeveloper>${escXml(act.repDeveloper)}</RepDeveloper>`,
    `  <RepDeveloperBasis>${escXml(act.repDeveloperBasis)}</RepDeveloperBasis>`,
    `  <RepContractor>${escXml(act.repContractor)}</RepContractor>`,
    `  <RepContractorBasis>${escXml(act.repContractorBasis)}</RepContractorBasis>`,
    `  <RepContractorQuality>${escXml(act.repContractorQuality)}</RepContractorQuality>`,
    `  <RepContractorQualityBasis>${escXml(act.repContractorQualityBasis)}</RepContractorQualityBasis>`,
    `  <RepDesigner>${escXml(act.repDesigner)}</RepDesigner>`,
    `  <RepDesignerBasis>${escXml(act.repDesignerBasis)}</RepDesignerBasis>`,
    `  <RepSubcontractor>${escXml(act.repSubcontractor)}</RepSubcontractor>`,
    `  <RepSubcontractorBasis>${escXml(act.repSubcontractorBasis)}</RepSubcontractorBasis>`,
    `  <CreatedAt>${escXml(act.createdAt)}</CreatedAt>`,
    `  <UpdatedAt>${escXml(act.updatedAt)}</UpdatedAt>`,
    `  <Revision>${act.revision}</Revision>`,
    '  <AttachmentIds>',
    ...act.attachmentIds.map(id => `    <Id>${escXml(id)}</Id>`),
    '  </AttachmentIds>',
    '  <Signatures>',
  ];
  for (const role of ACT_SIGNATORY_ROLES) {
    const signature = summary.signatures[role];
    lines.push(`    <Signature ${attrsLine([
      ['role', role],
      ['signed', String(signature.signed)],
      ['signedDate', signature.signedDate ?? ''],
      ['originalReceived', String(signature.originalReceived)],
      ['signer', signature.signer],
      ['basis', signature.basis],
      ['dueDate', signature.dueDate ?? ''],
      ['esignCode', signature.esignCode ?? ''],
    ])} />`);
  }
  lines.push('  </Signatures>');
  const process = act.signing;
  lines.push(`  <SigningProcess ${attrsLine([
    ['status', process?.status ?? 'in_progress'],
    ['returnedBy', process?.returnedBy ?? ''],
    ['returnedAt', process?.returnedAt ?? ''],
    ['returnComment', process?.returnComment ?? ''],
  ])}>`);
  for (const entry of process?.log ?? []) {
    lines.push(`    <LogEntry ${attrsLine([
      ['id', entry.id],
      ['at', entry.at],
      ['action', entry.action],
      ['role', entry.role ?? ''],
      ['actor', entry.actor],
      ['comment', entry.comment],
      ['signedDate', entry.signedDate ?? ''],
      ['esignCode', entry.esignCode ?? ''],
    ])} />`);
  }
  lines.push('  </SigningProcess>');
  lines.push('</ExecutiveAct>');
  return lines.join('\n');
}

/** Разбирает XML акта, сформированный buildActExchangeXml (для импорта и архивов). */
export function parseActExchangeXml(xml: string): ExecutiveActRecord | null {
  if (!/<ExecutiveAct\b/.test(xml)) return null;
  const templateRaw = extractTagText(xml, 'TemplateId');
  const templateId = (ACT_TEMPLATE_IDS as readonly string[]).includes(templateRaw)
    ? templateRaw as ActFormTemplateId
    : 'aosr-344';
  const statusRaw = extractTagText(xml, 'Status');
  const signatures: Partial<ActPartySignatures> = {};
  for (const block of extractBlocks(xml, 'Signatures')) {
    for (const attrs of extractEmptyTags(block, 'Signature')) {
      const role = attrString(attrs, 'role');
      if (!(ROLE_VALUES as readonly string[]).includes(role)) continue;
      signatures[role as ActSignatoryRole] = {
        signed: attrBool(attrs, 'signed'),
        signedDate: attrString(attrs, 'signedDate') || null,
        originalReceived: attrBool(attrs, 'originalReceived'),
        signer: attrString(attrs, 'signer'),
        basis: attrString(attrs, 'basis'),
        dueDate: attrString(attrs, 'dueDate') || null,
        esignCode: attrString(attrs, 'esignCode') || null,
      };
    }
  }
  let signing: ActSigningProcess | undefined;
  const processOpen = /<SigningProcess\b([^>]*)>/.exec(xml);
  for (const block of extractBlocks(xml, 'SigningProcess')) {
    const attrs = processOpen ? parseAttrs(processOpen[1]) : {};
    const log: ActSigningLogEntry[] = extractEmptyTags(block, 'LogEntry').map(entry => ({
      id: attrString(entry, 'id') || crypto.randomUUID(),
      at: attrString(entry, 'at'),
      action: (ACTION_VALUES as readonly string[]).includes(attrString(entry, 'action'))
        ? attrString(entry, 'action') as ActSigningLogEntry['action']
        : 'signed',
      role: (ROLE_VALUES as readonly string[]).includes(attrString(entry, 'role'))
        ? attrString(entry, 'role') as ActSignatoryRole
        : null,
      actor: attrString(entry, 'actor'),
      comment: attrString(entry, 'comment'),
      signedDate: attrString(entry, 'signedDate') || null,
      esignCode: attrString(entry, 'esignCode') || null,
    }));
    signing = {
      status: attrString(attrs, 'status') === 'returned' ? 'returned' : 'in_progress',
      returnedBy: (ROLE_VALUES as readonly string[]).includes(attrString(attrs, 'returnedBy'))
        ? attrString(attrs, 'returnedBy') as ActSignatoryRole
        : null,
      returnedAt: attrString(attrs, 'returnedAt') || null,
      returnComment: attrString(attrs, 'returnComment'),
      log,
    };
  }
  const attachmentIds = extractBlocks(xml, 'AttachmentIds')
    .flatMap(block => extractBlocks(block, 'Id').map(id => decodeXml(id.trim())))
    .filter(Boolean);
  const numTag = (tag: string, fallback: number): number => {
    const value = Number(extractTagText(xml, tag));
    return Number.isFinite(value) ? value : fallback;
  };
  const revision = Math.max(1, Math.round(numTag('Revision', 1)));
  return {
    id: extractTagText(xml, 'Id'),
    projectId: extractTagText(xml, 'ProjectId'),
    elementId: extractTagText(xml, 'ElementId') || null,
    templateId,
    actNumber: extractTagText(xml, 'ActNumber'),
    actDate: extractTagText(xml, 'ActDate'),
    objectName: extractTagText(xml, 'ObjectName'),
    locationAxis: extractTagText(xml, 'LocationAxis'),
    workDescription: extractTagText(xml, 'WorkDescription'),
    projectDocsRef: extractTagText(xml, 'ProjectDocsRef'),
    materialsAndCerts: extractTagText(xml, 'MaterialsAndCerts'),
    testingAndSurveys: extractTagText(xml, 'TestingAndSurveys'),
    startDate: extractTagText(xml, 'StartDate'),
    endDate: extractTagText(xml, 'EndDate'),
    normComplianceRef: extractTagText(xml, 'NormComplianceRef'),
    nextWorkAllowed: extractTagText(xml, 'NextWorkAllowed'),
    attachmentsNote: extractTagText(xml, 'AttachmentsNote'),
    copiesCount: Math.max(1, Math.min(20, Math.round(numTag('CopiesCount', 3)))),
    developerOrg: extractTagText(xml, 'DeveloperOrg'),
    contractorOrg: extractTagText(xml, 'ContractorOrg'),
    subcontractorOrg: extractTagText(xml, 'SubcontractorOrg'),
    designerOrg: extractTagText(xml, 'DesignerOrg'),
    repDeveloper: extractTagText(xml, 'RepDeveloper'),
    repDeveloperBasis: extractTagText(xml, 'RepDeveloperBasis'),
    repContractor: extractTagText(xml, 'RepContractor'),
    repContractorBasis: extractTagText(xml, 'RepContractorBasis'),
    repContractorQuality: extractTagText(xml, 'RepContractorQuality'),
    repContractorQualityBasis: extractTagText(xml, 'RepContractorQualityBasis'),
    repDesigner: extractTagText(xml, 'RepDesigner'),
    repDesignerBasis: extractTagText(xml, 'RepDesignerBasis'),
    repSubcontractor: extractTagText(xml, 'RepSubcontractor'),
    repSubcontractorBasis: extractTagText(xml, 'RepSubcontractorBasis'),
    attachmentIds,
    status: statusRaw === 'signed' ? 'signed' : 'draft',
    signatures: Object.keys(signatures).length > 0 ? signatures : undefined,
    signing,
    createdAt: extractTagText(xml, 'CreatedAt'),
    updatedAt: extractTagText(xml, 'UpdatedAt'),
    revision,
  };
}

/* ------------------------------------------------------------------ */
/* Входные данные и XML-реестры                                        */
/* ------------------------------------------------------------------ */

export interface IdExchangeInput {
  project: Project;
  objectName?: string;
  participants: ProjectParticipantsTemplate | null;
  elements: readonly ConstructionElement[];
  workItems: readonly WorkVolumeItem[];
  acts: readonly ExecutiveActRecord[];
  batches: readonly MaterialBatchRecord[];
  inspections: readonly FieldInspectionRecord[];
  geodeticPoints: readonly GeodeticMeasurement[];
  pourLogs: readonly ConcretePourLog[];
  weldingLogs: readonly WeldingLogEntry[];
  kokkList: readonly KokkInspectionRecord[];
  testReports: readonly TestReportRecord[];
  notices: readonly ConstructionNoticeRecord[];
  installLogs: readonly InstallLogEntry[];
  attachments: readonly FieldAttachment[];
  today?: string;
}

function buildExchangeKit(input: IdExchangeInput): IdKitModel {
  const batchScanOwnerIds = [...new Set(
    input.attachments.filter(att => att.ownerKind === 'batch').map(att => att.ownerId),
  )];
  return buildIdKit({
    elements: input.elements,
    workItems: input.workItems,
    acts: input.acts,
    batches: input.batches,
    batchScanOwnerIds,
    inspections: input.inspections,
    geodeticPoints: input.geodeticPoints,
    pourLogs: input.pourLogs,
    weldingLogs: input.weldingLogs,
    kokkList: input.kokkList,
    testReports: input.testReports,
    notices: input.notices,
    installLogs: input.installLogs,
    today: input.today,
  });
}

function objectDisplayName(input: IdExchangeInput): string {
  return input.objectName?.trim() || input.participants?.objectFullName?.trim() || input.project.name;
}

function projectElementXml(input: IdExchangeInput): string {
  return `<Project ${attrsLine([
    ['id', input.project.id],
    ['code', input.project.code],
    ['name', input.project.name],
    ['objectName', objectDisplayName(input)],
  ])} />`;
}

function summaryElementXml(kit: IdKitModel): string {
  const s = kit.summary;
  return `<Summary ${attrsLine([
    ['readinessPercent', s.readinessPercent],
    ['status', s.status],
    ['statusLabel', s.statusLabel],
    ['documentsCount', s.documentsCount],
    ['pagesEstimate', s.pagesEstimate],
    ['actsTotal', s.actsTotal],
    ['actsSigned', s.actsSigned],
    ['actsUnsigned', s.actsUnsigned],
    ['batchScansMissing', s.batchScansMissing],
    ['testsFailed', s.testsFailed],
    ['openDefects', s.openDefects],
    ['geoFailing', s.geoFailing],
    ['weldingRework', s.weldingRework],
    ['noticesDraft', s.noticesDraft],
  ])} />`;
}

function documentsElementXml(kit: IdKitModel): string {
  const lines = ['  <Documents>'];
  for (const doc of kit.documents) {
    lines.push(`    <Document ${attrsLine([
      ['key', doc.key],
      ['category', doc.categoryId],
      ['kind', doc.kind],
      ['recordId', doc.recordId],
      ['number', doc.number],
      ['date', doc.date],
      ['title', doc.title],
      ['status', doc.statusLabel],
      ['format', doc.format],
      ['pagesEstimate', doc.pagesEstimate],
    ])} />`);
  }
  lines.push('  </Documents>');
  return lines.join('\n');
}

function signaturesElementXml(acts: readonly ExecutiveActRecord[]): string {
  const lines = ['  <Signatures>'];
  for (const act of acts) {
    const view = buildActSigningView(act);
    lines.push(`    <Act ${attrsLine([
      ['actId', view.actId],
      ['actNumber', view.actNumber],
      ['actDate', view.actDate],
      ['templateId', view.templateId],
      ['status', view.status],
      ['signedCount', view.signedCount],
      ['totalCount', view.totalCount],
      ['verifyCode', view.verifyCode],
      ['qrPayload', view.qrPayload],
    ])}>`);
    for (const party of view.parties) {
      lines.push(`      <Party ${attrsLine([
        ['role', party.role],
        ['roleLabel', party.roleLabel],
        ['signer', party.signer],
        ['basis', party.basis],
        ['signed', String(party.signed)],
        ['signedDate', party.signedDate ?? ''],
        ['originalReceived', String(party.originalReceived)],
        ['dueDate', party.dueDate ?? ''],
        ['esignCode', party.esignCode ?? ''],
        ['esignValid', String(party.esignValid)],
      ])} />`);
    }
    for (const event of view.log) {
      lines.push(`      <Event ${attrsLine([
        ['at', event.at],
        ['action', event.action],
        ['role', event.role ?? ''],
        ['actor', event.actor],
        ['comment', event.comment],
        ['esignCode', event.esignCode ?? ''],
      ])} />`);
    }
    lines.push('    </Act>');
  }
  lines.push('  </Signatures>');
  return lines.join('\n');
}

/** Открытый XML-реестр комплекта ИД (опись документов и сводка готовности). */
export function buildIdRegistryXml(args: { input: IdExchangeInput; kit?: IdKitModel; generatedAt?: string }): string {
  const kit = args.kit ?? buildExchangeKit(args.input);
  const generatedAt = args.generatedAt ?? new Date().toISOString();
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<IdRegistry ${attrsLine([
      ['FormatVersion', ID_EXCHANGE_FORMAT_VERSION],
      ['GeneratedAt', generatedAt],
      ['projectId', args.input.project.id],
      ['projectCode', args.input.project.code],
      ['projectName', args.input.project.name],
      ['objectName', objectDisplayName(args.input)],
    ])}>`,
    `  ${projectElementXml(args.input)}`,
    `  ${summaryElementXml(kit)}`,
    documentsElementXml(kit),
    '</IdRegistry>',
  ].join('\n');
}

/** Открытый XML-реестр подписей и ЭЦП/ЭДО по актам проекта. */
export function buildSignatureRegistryXml(acts: readonly ExecutiveActRecord[], generatedAt = new Date().toISOString()): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<SignatureRegistry ${attrsLine([
      ['FormatVersion', ID_EXCHANGE_FORMAT_VERSION],
      ['GeneratedAt', generatedAt],
      ['actsTotal', acts.length],
    ])}>`,
    signaturesElementXml(acts),
    '</SignatureRegistry>',
  ].join('\n');
}

/** Единый XML-пакет обмена ИД (опись, сводка и подписи) для ЭДО и внешних API. */
export function buildIdExchangeXml(args: { input: IdExchangeInput; kit?: IdKitModel; generatedAt?: string }): string {
  const kit = args.kit ?? buildExchangeKit(args.input);
  const generatedAt = args.generatedAt ?? new Date().toISOString();
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<IdExchangePackage ${attrsLine([
      ['FormatVersion', ID_EXCHANGE_FORMAT_VERSION],
      ['GeneratedAt', generatedAt],
      ['projectId', args.input.project.id],
      ['projectCode', args.input.project.code],
      ['projectName', args.input.project.name],
      ['objectName', objectDisplayName(args.input)],
    ])}>`,
    `  ${projectElementXml(args.input)}`,
    `  ${summaryElementXml(kit)}`,
    documentsElementXml(kit),
    signaturesElementXml(args.input.acts),
    '</IdExchangePackage>',
  ].join('\n');
}

/** То же содержимое в JSON — для передачи во внешние системы заказчика. */
export function buildIdExchangeJson(args: { input: IdExchangeInput; kit?: IdKitModel; generatedAt?: string }): Record<string, unknown> {
  const kit = args.kit ?? buildExchangeKit(args.input);
  const generatedAt = args.generatedAt ?? new Date().toISOString();
  const s = kit.summary;
  return {
    format: 'id-exchange/1.0',
    generatedAt,
    project: {
      id: args.input.project.id,
      code: args.input.project.code,
      name: args.input.project.name,
      objectName: objectDisplayName(args.input),
    },
    summary: {
      readinessPercent: s.readinessPercent,
      status: s.status,
      statusLabel: s.statusLabel,
      documentsCount: s.documentsCount,
      pagesEstimate: s.pagesEstimate,
      actsTotal: s.actsTotal,
      actsSigned: s.actsSigned,
      actsUnsigned: s.actsUnsigned,
      batchScansMissing: s.batchScansMissing,
      testsFailed: s.testsFailed,
      openDefects: s.openDefects,
      geoFailing: s.geoFailing,
      weldingRework: s.weldingRework,
      noticesDraft: s.noticesDraft,
    },
    documents: kit.documents.map(doc => ({
      key: doc.key,
      category: doc.categoryId,
      categoryLabel: ID_KIT_CATEGORY_LABELS[doc.categoryId],
      kind: doc.kind,
      recordId: doc.recordId,
      number: doc.number,
      date: doc.date,
      title: doc.title,
      status: doc.statusLabel,
      format: doc.format,
      pagesEstimate: doc.pagesEstimate,
    })),
    acts: args.input.acts.map(act => {
      const view = buildActSigningView(act);
      return {
        actId: view.actId,
        actNumber: view.actNumber,
        actDate: view.actDate,
        templateId: view.templateId,
        status: view.status,
        signedCount: view.signedCount,
        totalCount: view.totalCount,
        verifyCode: view.verifyCode,
        qrPayload: view.qrPayload,
        parties: view.parties.map(party => ({
          role: party.role,
          signer: party.signer,
          signed: party.signed,
          signedDate: party.signedDate,
          originalReceived: party.originalReceived,
          dueDate: party.dueDate,
          esignCode: party.esignCode,
          esignValid: party.esignValid,
        })),
        log: view.log,
      };
    }),
  };
}

/* ------------------------------------------------------------------ */
/* PDF/A: том ИД                                                       */
/* ------------------------------------------------------------------ */

function elementLabel(input: IdExchangeInput, elementId: string | null): string {
  if (!elementId) return '—';
  const element = input.elements.find(el => el.id === elementId);
  return element ? `${element.code} · ${element.name}` : elementId;
}

/** Блоки PDF/A: том комплекта ИД (сводка, опись и акты). */
export function buildIdExchangePdfBlocks(input: IdExchangeInput, kit?: IdKitModel): PdfBlock[] {
  const model = kit ?? buildExchangeKit(input);
  const s = model.summary;
  const objectName = objectDisplayName(input);
  const blocks: PdfBlock[] = [
    {
      kind: 'title',
      text: 'КОМПЛЕКТ ИСПОЛНИТЕЛЬНОЙ ДОКУМЕНТАЦИИ',
      subtitle: `${objectName} · ${input.project.code} · ${input.project.name}`,
    },
    { kind: 'field', label: 'Объект капитального строительства', value: objectName },
    { kind: 'field', label: 'Проект', value: `${input.project.code || '—'} · ${input.project.name}` },
    { kind: 'field', label: 'Застройщик / технический заказчик', value: input.participants?.developerOrg || '—' },
    { kind: 'field', label: 'Генподрядчик', value: input.participants?.contractorOrg || '—' },
    { kind: 'field', label: 'Дата формирования', value: new Date().toLocaleString('ru-RU') },
    { kind: 'field', label: 'Готовность комплекта', value: `${s.readinessPercent}% · ${s.statusLabel}` },
    {
      kind: 'field',
      label: 'Состав тома',
      value: `${s.documentsCount} док. · ~${s.pagesEstimate} л. · акты: подписано ${s.actsSigned} из ${s.actsTotal}`,
    },
    { kind: 'heading', text: '1. Сводка комплекта ИД', level: 1 },
    {
      kind: 'table',
      headers: ['Показатель', 'Значение'],
      colWidthsPct: [62, 38],
      rows: [
        ['Готовность комплекта, %', s.readinessPercent],
        ['Статус', s.statusLabel],
        ['Документов в томе ИД', s.documentsCount],
        ['Акты: подписано / всего', `${s.actsSigned} / ${s.actsTotal}`],
        ['Партии без скана паспорта', s.batchScansMissing],
        ['Протоколы испытаний: не проходят', s.testsFailed],
        ['Открытые замечания', s.openDefects],
        ['Геодезия: вне допуска', s.geoFailing],
        ['Сварка: на исправлении', s.weldingRework],
        ['Извещения: черновики', s.noticesDraft],
      ],
    },
    { kind: 'heading', text: '2. Что мешает сдаче', level: 1 },
    ...(model.blockers.length > 0
      ? [{
        kind: 'table' as const,
        headers: ['№', 'Важность', 'Что мешает', 'Подробности'],
        colWidthsPct: [6, 14, 30, 50],
        rows: model.blockers.map((blocker, index) => [
          index + 1,
          blocker.severity === 'critical' ? 'Критично' : 'Внимание',
          blocker.title,
          blocker.detail,
        ]),
      }]
      : [{ kind: 'paragraph' as const, text: 'Блокеров нет — комплект можно передавать заказчику.' }]),
    { kind: 'heading', text: '3. Опись документов комплекта ИД', level: 1 },
    {
      kind: 'table',
      headers: ['№', 'Раздел', 'Номер и дата', 'Наименование документа', 'Статус'],
      colWidthsPct: [6, 16, 16, 42, 20],
      rows: model.documents.length > 0
        ? model.documents.map((doc, index) => [
          index + 1,
          ID_KIT_CATEGORY_LABELS[doc.categoryId],
          doc.number,
          doc.title,
          doc.statusLabel,
        ])
        : [['—', '—', '—', 'Документы не сформированы', '—']],
    },
  ];

  for (const act of input.acts) {
    const view = buildActSigningView(act);
    blocks.push({ kind: 'pagebreak' });
    blocks.push({
      kind: 'title',
      text: `Акт ${getActTemplateMeta(act.templateId).shortName} № ${act.actNumber}`,
      subtitle: `${objectName} · ${act.actDate}`,
    });
    blocks.push({ kind: 'field', label: 'Объект капитального строительства', value: act.objectName || objectName });
    blocks.push({ kind: 'field', label: 'Место выполнения / оси', value: act.locationAxis || '—' });
    blocks.push({ kind: 'field', label: 'Элемент конструкции', value: elementLabel(input, act.elementId) });
    blocks.push({ kind: 'field', label: '1. Предъявленные работы / конструкции', value: act.workDescription || '—' });
    blocks.push({ kind: 'field', label: '2. Проектная документация', value: act.projectDocsRef || '—' });
    blocks.push({ kind: 'field', label: '3. Материалы, изделия, сертификаты', value: act.materialsAndCerts || '—' });
    blocks.push({ kind: 'field', label: '4. Исполнительные схемы, испытания, замеры', value: act.testingAndSurveys || '—' });
    blocks.push({ kind: 'field', label: '5. Даты начала и окончания работ', value: `${act.startDate || '—'} — ${act.endDate || '—'}` });
    blocks.push({ kind: 'field', label: '5а. Нормативные требования', value: act.normComplianceRef || getActTemplateMeta(act.templateId).defaultNormRef });
    blocks.push({ kind: 'field', label: '6. Разрешение последующих работ', value: act.nextWorkAllowed || '—' });
    blocks.push({ kind: 'field', label: '7. Приложения и дополнительные сведения', value: act.attachmentsNote || '—' });
    blocks.push({ kind: 'field', label: 'Застройщик / техн. заказчик', value: act.developerOrg || '—' });
    blocks.push({ kind: 'field', label: 'Генподрядчик', value: act.contractorOrg || '—' });
    blocks.push({ kind: 'field', label: 'Проектировщик', value: act.designerOrg || '—' });
    blocks.push({ kind: 'heading', text: 'Подписание сторонами', level: 2 });
    blocks.push({
      kind: 'table',
      headers: ['Сторона', 'Подписано', 'Оригинал', 'Должность, Ф.И.О. / ЭП'],
      colWidthsPct: [30, 16, 12, 42],
      rows: view.parties.map(party => [
        party.roleLabel,
        party.signed ? `да, ${party.signedDate ?? ''}` : (party.dueDate ? `нет (срок ${party.dueDate})` : 'нет'),
        party.signed ? (party.originalReceived ? 'получен' : 'нет') : '—',
        `${party.signer || '—'}${party.esignCode ? ` · ${party.esignCode}${party.esignValid ? '' : ' (код не подтверждён)'}` : ''}`,
      ]),
    });
    blocks.push({
      kind: 'paragraph',
      text: `Статус подписания: ${view.statusLabel}. Код подтверждения: ${view.verifyCode}.`,
      small: true,
    });
    if (view.status === 'returned') {
      blocks.push({
        kind: 'paragraph',
        text: `Возвращено на доработку: ${view.returnedByLabel || 'сторона не указана'}${view.returnComment ? ` — ${view.returnComment}` : ''}.`,
        small: true,
      });
    }
    if (view.log.length > 0) {
      blocks.push({ kind: 'heading', text: 'Журнал действий', level: 2 });
      for (const entry of view.log) {
        blocks.push({
          kind: 'paragraph',
          text: `${entry.at.slice(0, 16).replace('T', ' ')} · ${ACT_SIGNING_ACTION_LABELS[entry.action]}${entry.role ? ` · ${entry.role}` : ''} · ${entry.actor}${entry.comment ? ` — ${entry.comment}` : ''}`,
          small: true,
        });
      }
    }
  }
  blocks.push({ kind: 'heading', text: 'Примечание', level: 2 });
  blocks.push({
    kind: 'paragraph',
    text: 'Документ сформирован в Инженерный офис PRO в архивном формате PDF/A (PDF 1.4, встроенный шрифт LiberationSans, XMP-метаданные PDF/A-1b, без шифрования).',
    small: true,
  });
  return blocks;
}

/** Собирает том комплекта ИД в один PDF/A-файл. */
export function buildIdExchangePdfA(args: { input: IdExchangeInput; fontBytes: Uint8Array; kit?: IdKitModel }): Uint8Array {
  const kit = args.kit ?? buildExchangeKit(args.input);
  return buildPdfA({
    title: 'КОМПЛЕКТ ИСПОЛНИТЕЛЬНОЙ ДОКУМЕНТАЦИИ',
    subtitle: `${objectDisplayName(args.input)} · ${args.input.project.name}`,
    blocks: buildIdExchangePdfBlocks(args.input, kit),
    fontBytes: args.fontBytes,
  });
}

/* ------------------------------------------------------------------ */
/* Схемы DWG / DXF                                                     */
/* ------------------------------------------------------------------ */

export interface SchemeAnalysis {
  format: 'dxf' | 'dwg';
  entityCount: number | null;
  pointCount: number;
  segmentCount: number;
  polylineCount: number;
  dimensionCount: number;
  layerCount: number;
  blockCount: number;
  units: string;
  bounds: { width: number; height: number } | null;
  previewSvg: string | null;
  warnings: string[];
}

function schemePreviewSvg(entities: ReturnType<typeof parseDxfDocument>['entities']): { svg: string | null; bounds: { width: number; height: number } | null } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const entity of entities) {
    if (entity.kind === 'point') {
      xs.push(entity.position.x); ys.push(entity.position.y);
    } else if (entity.kind === 'segment' || entity.kind === 'dimension') {
      xs.push(entity.start.x, entity.end.x); ys.push(entity.start.y, entity.end.y);
    } else if (entity.kind === 'polyline') {
      for (const point of entity.points) { xs.push(point.x); ys.push(point.y); }
    }
  }
  if (xs.length === 0 || ys.length === 0) return { svg: null, bounds: null };
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const widthM = maxX - minX;
  const heightM = maxY - minY;
  const W = 400, H = 260, pad = 14;
  const span = Math.max(widthM, heightM, 1e-6);
  const scale = Math.min((W - pad * 2) / Math.max(widthM, span * 0.25), (H - pad * 2) / Math.max(heightM, span * 0.25));
  const mapX = (x: number) => (pad + (x - minX) * scale).toFixed(1);
  const mapY = (y: number) => (H - pad - (y - minY) * scale).toFixed(1);
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Схема из DXF">`,
    `<rect x="0" y="0" width="${W}" height="${H}" fill="#0f1c2b" stroke="#2b4259" rx="8"/>`,
  ];
  for (const entity of entities) {
    if (entity.kind === 'point') {
      parts.push(`<circle cx="${mapX(entity.position.x)}" cy="${mapY(entity.position.y)}" r="1.6" fill="#38bdf8"/>`);
    } else if (entity.kind === 'segment' || entity.kind === 'dimension') {
      parts.push(`<line x1="${mapX(entity.start.x)}" y1="${mapY(entity.start.y)}" x2="${mapX(entity.end.x)}" y2="${mapY(entity.end.y)}" stroke="#7dd3fc" stroke-width="1.1"/>`);
    } else if (entity.kind === 'polyline' && entity.points.length >= 2) {
      const points = entity.points.map(point => `${mapX(point.x)},${mapY(point.y)}`).join(' ');
      parts.push(`<${entity.closed ? 'polygon' : 'polyline'} points="${points}" fill="none" stroke="#facc15" stroke-width="1.2"/>`);
    }
  }
  parts.push('</svg>');
  return { svg: parts.join(''), bounds: { width: Math.round(widthM * 1000) / 1000, height: Math.round(heightM * 1000) / 1000 } };
}

/** Разбирает DXF (слои, блоки, размеры, примитивы) или распознаёт DWG (бинарный формат) для импорта схем. */
export function analyzeSchemeFile(fileName: string, bytes: Uint8Array): SchemeAnalysis {
  const lower = fileName.toLowerCase();
  const magic = bytes.length >= 6 ? String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) : '';
  const isDwg = lower.endsWith('.dwg') || magic === 'AC10';
  if (isDwg) {
    const header = magic === 'AC10' && bytes.length >= 6
      ? String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5])
      : 'AC10';
    const versionLabels: Record<string, string> = {
      AC1009: 'R11/R12', AC1012: 'R13', AC1014: 'R14', AC1015: 'AutoCAD 2000', AC1018: 'AutoCAD 2004',
      AC1021: 'AutoCAD 2007', AC1024: 'AutoCAD 2010', AC1027: 'AutoCAD 2013', AC1032: 'AutoCAD 2018',
    };
    return {
      format: 'dwg',
      entityCount: null,
      pointCount: 0,
      segmentCount: 0,
      polylineCount: 0,
      dimensionCount: 0,
      layerCount: 0,
      blockCount: 0,
      units: 'unknown',
      bounds: null,
      previewSvg: null,
      warnings: [`DWG (${versionLabels[header] ?? header}) — бинарный формат: файл сохранён как схема без разбора примитивов. Для разбора слоёв, блоков и размеров пересохраните чертёж в DXF через конвертер (ODA File Converter, AutoCAD SAVEAS DXF, LibreCAD) или подключите URL конвертера ниже.`],
    };
  }
  const warnings: string[] = [];
  let text = '';
  try {
    text = utf8.decode(bytes);
  } catch {
    text = '';
  }
  const document = parseDxfDocument(text);
  const pointCount = document.entities.filter(entity => entity.kind === 'point').length;
  const segmentCount = document.entities.filter(entity => entity.kind === 'segment' || entity.kind === 'dimension').length;
  const polylineCount = document.entities.filter(entity => entity.kind === 'polyline').length;
  warnings.push(...document.warnings);
  if (document.entities.length === 0) {
    warnings.push('В DXF не найдено примитивов POINT / LINE / LWPOLYLINE / POLYLINE / CIRCLE / DIMENSION.');
  }
  const preview = schemePreviewSvg(document.entities);
  return {
    format: 'dxf',
    entityCount: document.entities.length,
    pointCount,
    segmentCount,
    polylineCount,
    dimensionCount: document.dimensions,
    layerCount: document.layers.length,
    blockCount: document.blocks,
    units: document.units,
    bounds: preview.bounds,
    previewSvg: preview.svg,
    warnings,
  };
}

/* ------------------------------------------------------------------ */
/* Полный пакет обмена (ZIP)                                           */
/* ------------------------------------------------------------------ */

export interface IdExchangePackageResult {
  blob: Blob;
  fileName: string;
  files: Array<{ path: string; kind: string; size: number; sha256: string }>;
  hasPdfA: boolean;
  hasSchemes: boolean;
}

export async function buildIdExchangePackage(args: {
  input: IdExchangeInput;
  fontBytes?: Uint8Array | null;
}): Promise<IdExchangePackageResult> {
  const { input } = args;
  const kit = buildExchangeKit(input);
  const generatedAt = new Date().toISOString();
  const payload: Array<{ path: string; kind: string; bytes: Uint8Array }> = [];

  payload.push({
    path: '01_Опись/registry.xml',
    kind: 'registry',
    bytes: utf8.encode(buildIdRegistryXml({ input, kit, generatedAt })),
  });
  payload.push({
    path: '01_Опись/signatures.xml',
    kind: 'signatures',
    bytes: utf8.encode(buildSignatureRegistryXml(input.acts, generatedAt)),
  });
  for (const act of input.acts) {
    const name = `${safeToken(act.templateId, 'act')}-N${safeToken(act.actNumber, act.id.slice(0, 6))}-${act.id.slice(0, 6)}.xml`;
    payload.push({
      path: `02_Акты_XML/${name}`,
      kind: 'act-xml',
      bytes: utf8.encode(buildActExchangeXml(act)),
    });
  }
  payload.push({
    path: '03_Журналы/ОЖР.xml',
    kind: 'journal-ojr',
    bytes: utf8.encode(buildOjrMinstroyXml({
      project: input.project,
      inspections: input.inspections,
      pourLogs: input.pourLogs,
      weldingLogs: input.weldingLogs,
    })),
  });
  payload.push({
    path: '03_Журналы/ЖВК.xml',
    kind: 'journal-jvk',
    bytes: utf8.encode(buildJvkMinstroyXml({ project: input.project, batches: input.batches })),
  });

  let hasPdfA = false;
  if (args.fontBytes && args.fontBytes.length > 0) {
    const pdfBytes = buildIdExchangePdfA({ input, fontBytes: args.fontBytes, kit });
    payload.push({ path: '04_PDFA/Том_ИД.pdf', kind: 'pdfa', bytes: pdfBytes });
    hasPdfA = true;
  }

  const schemes = input.attachments.filter(att => att.ownerKind === 'scheme');
  for (const scheme of schemes) {
    const bytes = base64ToBytes(scheme.dataBase64);
    payload.push({
      path: `05_Схемы/${safeToken(scheme.fileName.replace(/\.[^.]+$/, ''), scheme.id.slice(0, 6))}${scheme.fileName.match(/\.[^.]+$/)?.[0] ?? ''}`,
      kind: 'scheme',
      bytes,
    });
  }

  const manifestFiles: IdExchangePackageResult['files'] = [];
  for (const file of payload) {
    manifestFiles.push({
      path: file.path,
      kind: file.kind,
      size: file.bytes.length,
      sha256: await sha256Hex(file.bytes),
    });
  }
  const manifestXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<IdExchangeManifest ${attrsLine([
      ['FormatVersion', ID_EXCHANGE_FORMAT_VERSION],
      ['GeneratedAt', generatedAt],
      ['App', 'Инженерный офис PRO'],
      ['projectId', input.project.id],
      ['projectCode', input.project.code],
      ['projectName', input.project.name],
      ['objectName', objectDisplayName(input)],
      ['documents', kit.summary.documentsCount],
      ['acts', input.acts.length],
      ['signedActs', kit.summary.actsSigned],
      ['readinessPercent', kit.summary.readinessPercent],
      ['hasPdfA', String(hasPdfA)],
      ['schemes', String(schemes.length)],
    ])}>`,
    '  <Files>',
    ...manifestFiles.map(file => `    <File ${attrsLine([
      ['path', file.path],
      ['kind', file.kind],
      ['size', file.size],
      ['sha256', file.sha256],
    ])} />`),
    '  </Files>',
    '</IdExchangeManifest>',
  ].join('\n');

  const zipEntries = [
    { path: 'manifest.xml', data: utf8.encode(manifestXml) },
    ...payload.map(file => ({ path: file.path, data: file.bytes })),
  ];
  const zipBytes = createZip(zipEntries);
  const fileName = `ID-exchange-${safeToken(input.project.code, 'project')}-${(input.today ?? new Date().toISOString().slice(0, 10))}.zip`;
  return {
    blob: new Blob([zipBytes], { type: 'application/zip' }),
    fileName,
    files: manifestFiles,
    hasPdfA,
    hasSchemes: schemes.length > 0,
  };
}

/* ------------------------------------------------------------------ */
/* Проверка и импорт пакета                                            */
/* ------------------------------------------------------------------ */

export interface IdExchangeDocumentInfo {
  key: string;
  category: string;
  number: string;
  date: string;
  title: string;
  status: string;
}

export interface IdExchangeInspection {
  ok: boolean;
  sourceKind: 'zip' | 'xml';
  formatVersion: string;
  generatedAt: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  objectName: string;
  files: Array<{ path: string; kind: string; size: number; sha256: string }>;
  filesVerified: number;
  filesMismatched: string[];
  filesMissing: string[];
  documents: IdExchangeDocumentInfo[];
  acts: ExecutiveActRecord[];
  summary: {
    documents: number;
    acts: number;
    actsSigned: number;
    readinessPercent: number;
    esignCodes: number;
    esignValid: number;
    schemes: number;
  };
  schemeFiles: Array<{ path: string; fileName: string; sizeBytes: number; dataBase64: string }>;
  warnings: string[];
  errors: string[];
}

function parseRegistryContent(xml: string): {
  summaryAttrs: Record<string, string>;
  documents: IdExchangeDocumentInfo[];
} {
  const summaryMatch = /<Summary\b([^>]*?)\/?>/.exec(xml);
  const documents = extractEmptyTags(xml, 'Document').map(attrs => ({
    key: attrString(attrs, 'key'),
    category: attrString(attrs, 'category'),
    number: attrString(attrs, 'number'),
    date: attrString(attrs, 'date'),
    title: attrString(attrs, 'title'),
    status: attrString(attrs, 'status'),
  }));
  return { summaryAttrs: summaryMatch ? parseAttrs(summaryMatch[1]) : {}, documents };
}

function parseSignatureContent(xml: string): { acts: number; signedActs: number; esignCodes: number; esignValid: number } {
  let acts = 0;
  let signedActs = 0;
  let esignCodes = 0;
  let esignValid = 0;
  for (const attrs of extractEmptyTags(xml, 'Act')) {
    acts += 1;
    const signedCount = attrNumber(attrs, 'signedCount');
    const totalCount = attrNumber(attrs, 'totalCount', 5);
    if (totalCount > 0 && signedCount >= totalCount) signedActs += 1;
  }
  for (const attrs of extractEmptyTags(xml, 'Party')) {
    if (attrString(attrs, 'esignCode')) {
      esignCodes += 1;
      if (attrBool(attrs, 'esignValid')) esignValid += 1;
    }
  }
  return { acts, signedActs, esignCodes, esignValid };
}

function projectFromAttrs(attrs: Record<string, string>): { projectId: string; projectCode: string; projectName: string; objectName: string } {
  return {
    projectId: attrString(attrs, 'projectId') || attrString(attrs, 'id'),
    projectCode: attrString(attrs, 'projectCode') || attrString(attrs, 'code'),
    projectName: attrString(attrs, 'projectName') || attrString(attrs, 'name'),
    objectName: attrString(attrs, 'objectName'),
  };
}

/** Проверяет пакет обмена (ZIP или XML): состав, контрольные суммы, акты и подписи. */
export async function inspectIdExchangePackage(fileName: string, bytes: Uint8Array): Promise<IdExchangeInspection> {
  const warnings: string[] = [];
  const errors: string[] = [];
  const inspection: IdExchangeInspection = {
    ok: false,
    sourceKind: 'xml',
    formatVersion: '',
    generatedAt: '',
    projectId: '',
    projectCode: '',
    projectName: '',
    objectName: '',
    files: [],
    filesVerified: 0,
    filesMismatched: [],
    filesMissing: [],
    documents: [],
    acts: [],
    summary: { documents: 0, acts: 0, actsSigned: 0, readinessPercent: 0, esignCodes: 0, esignValid: 0, schemes: 0 },
    schemeFiles: [],
    warnings,
    errors,
  };

  const isZip = bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4B;
  if (isZip) {
    inspection.sourceKind = 'zip';
    let entries: Map<string, Uint8Array>;
    try {
      entries = readZip(bytes);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : 'Архив ZIP повреждён.');
      return inspection;
    }
    const manifestBytes = entries.get('manifest.xml');
    if (!manifestBytes) {
      errors.push('В пакете отсутствует manifest.xml.');
    } else {
      const manifestXml = utf8.decode(manifestBytes);
      const open = /<IdExchangeManifest\b([^>]*)>/.exec(manifestXml);
      const attrs = open ? parseAttrs(open[1]) : {};
      const project = projectFromAttrs(attrs);
      inspection.projectId = project.projectId;
      inspection.projectCode = project.projectCode;
      inspection.projectName = project.projectName;
      inspection.objectName = project.objectName;
      inspection.formatVersion = attrString(attrs, 'FormatVersion');
      inspection.generatedAt = attrString(attrs, 'GeneratedAt');
      inspection.files = extractEmptyTags(manifestXml, 'File').map(attrsFile => ({
        path: attrString(attrsFile, 'path'),
        kind: attrString(attrsFile, 'kind'),
        size: attrNumber(attrsFile, 'size'),
        sha256: attrString(attrsFile, 'sha256'),
      }));
      for (const file of inspection.files) {
        const data = entries.get(file.path);
        if (!data) {
          inspection.filesMissing.push(file.path);
          continue;
        }
        if (file.size > 0 && data.length !== file.size) {
          inspection.filesMismatched.push(file.path);
          continue;
        }
        if (file.sha256) {
          const digest = await sha256Hex(data);
          if (digest !== file.sha256) {
            inspection.filesMismatched.push(file.path);
            continue;
          }
        }
        inspection.filesVerified += 1;
      }
      if (inspection.filesMissing.length > 0) warnings.push(`В архиве отсутствуют файлы: ${inspection.filesMissing.length}.`);
      if (inspection.filesMismatched.length > 0) warnings.push(`Контрольные суммы не совпали: ${inspection.filesMismatched.length} файл(ов).`);
    }

    const findEntry = (suffix: string, kind?: string) => {
      if (kind) {
        const listed = inspection.files.find(file => file.kind === kind);
        if (listed && entries.has(listed.path)) return entries.get(listed.path)!;
      }
      for (const [path, data] of entries) {
        if (path === suffix || path.endsWith(`/${suffix}`)) return data;
      }
      return null;
    };

    const registryBytes = findEntry('registry.xml', 'registry');
    if (registryBytes) {
      const parsed = parseRegistryContent(utf8.decode(registryBytes));
      inspection.documents = parsed.documents;
      inspection.summary.documents = parsed.documents.length;
      inspection.summary.readinessPercent = attrNumber(parsed.summaryAttrs, 'readinessPercent');
      if (!inspection.projectName) {
        inspection.projectName = attrString(parsed.summaryAttrs, 'projectName');
        inspection.projectCode = attrString(parsed.summaryAttrs, 'projectCode');
        inspection.objectName = attrString(parsed.summaryAttrs, 'objectName');
      }
    } else {
      warnings.push('В пакете нет реестра 01_Опись/registry.xml.');
    }

    const signaturesBytes = findEntry('signatures.xml', 'signatures');
    if (signaturesBytes) {
      const sig = parseSignatureContent(utf8.decode(signaturesBytes));
      inspection.summary.actsSigned = sig.signedActs;
      inspection.summary.esignCodes = sig.esignCodes;
      inspection.summary.esignValid = sig.esignValid;
    }

    for (const [path, data] of entries) {
      if (path.startsWith('02_Акты_XML/') && path.toLowerCase().endsWith('.xml')) {
        const act = parseActExchangeXml(utf8.decode(data));
        if (act) inspection.acts.push(act);
        else warnings.push(`Не удалось разобрать акт: ${path}`);
      }
      if (path.startsWith('05_Схемы/')) {
        const cleanName = path.slice('05_Схемы/'.length);
        inspection.schemeFiles.push({
          path,
          fileName: cleanName,
          sizeBytes: data.length,
          dataBase64: bytesToBase64(data),
        });
      }
    }
    inspection.summary.acts = inspection.acts.length;
    inspection.summary.schemes = inspection.schemeFiles.length;
    if (inspection.acts.length === 0 && inspection.summary.actsSigned === 0) {
      // число актов берём из реестра подписей, если он есть
      const signaturesBytes2 = findEntry('signatures.xml', 'signatures');
      if (signaturesBytes2) inspection.summary.acts = parseSignatureContent(utf8.decode(signaturesBytes2)).acts;
    }
  } else {
    inspection.sourceKind = 'xml';
    let text = '';
    try {
      text = utf8.decode(bytes);
    } catch {
      errors.push(`Не удалось прочитать XML-файл «${fileName}».`);
      return inspection;
    }
    if (!/<[A-Za-z]/.test(text)) {
      errors.push(`Файл «${fileName}» не содержит XML-разметки.`);
      return inspection;
    }
    if (/<IdExchangePackage\b/.test(text)) {
      const open = /<IdExchangePackage\b([^>]*)>/.exec(text);
      const attrs = open ? parseAttrs(open[1]) : {};
      const project = projectFromAttrs(attrs);
      inspection.projectId = project.projectId;
      inspection.projectCode = project.projectCode;
      inspection.projectName = project.projectName;
      inspection.objectName = project.objectName;
      inspection.formatVersion = attrString(attrs, 'FormatVersion');
      inspection.generatedAt = attrString(attrs, 'GeneratedAt');
      const registry = parseRegistryContent(text);
      inspection.documents = registry.documents;
      inspection.summary.documents = registry.documents.length;
      inspection.summary.readinessPercent = attrNumber(registry.summaryAttrs, 'readinessPercent');
      const sig = parseSignatureContent(text);
      inspection.summary.acts = sig.acts;
      inspection.summary.actsSigned = sig.signedActs;
      inspection.summary.esignCodes = sig.esignCodes;
      inspection.summary.esignValid = sig.esignValid;
    } else if (/<ExecutiveAct\b/.test(text)) {
      const act = parseActExchangeXml(text);
      if (act) {
        inspection.acts.push(act);
        inspection.summary.acts = 1;
        inspection.projectId = act.projectId;
      } else {
        errors.push('Не удалось разобрать XML акта.');
      }
    } else if (/<IdRegistry\b/.test(text)) {
      const open = /<IdRegistry\b([^>]*)>/.exec(text);
      const attrs = open ? parseAttrs(open[1]) : {};
      const project = projectFromAttrs(attrs);
      inspection.projectId = project.projectId;
      inspection.projectCode = project.projectCode;
      inspection.projectName = project.projectName;
      inspection.objectName = project.objectName;
      inspection.formatVersion = attrString(attrs, 'FormatVersion');
      inspection.generatedAt = attrString(attrs, 'GeneratedAt');
      const registry = parseRegistryContent(text);
      inspection.documents = registry.documents;
      inspection.summary.documents = registry.documents.length;
      inspection.summary.readinessPercent = attrNumber(registry.summaryAttrs, 'readinessPercent');
    } else if (/<SignatureRegistry\b/.test(text)) {
      const open = /<SignatureRegistry\b([^>]*)>/.exec(text);
      const attrs = open ? parseAttrs(open[1]) : {};
      inspection.formatVersion = attrString(attrs, 'FormatVersion');
      inspection.generatedAt = attrString(attrs, 'GeneratedAt');
      const sig = parseSignatureContent(text);
      inspection.summary.acts = sig.acts;
      inspection.summary.actsSigned = sig.signedActs;
      inspection.summary.esignCodes = sig.esignCodes;
      inspection.summary.esignValid = sig.esignValid;
      warnings.push('Реестр подписей без описи документов: импорт актов недоступен.');
    } else {
      errors.push('Неизвестный формат XML. Ожидается пакет обмена ИД (IdExchangePackage, IdRegistry, ExecutiveAct или SignatureRegistry).');
    }
  }

  inspection.ok = errors.length === 0;
  return inspection;
}

/** План импорта актов из пакета обмена в проект (без записи в БД — чистая функция). */
export function planExchangeActImport(args: {
  incoming: readonly ExecutiveActRecord[];
  existing: readonly ExecutiveActRecord[];
  targetProjectId: string;
}): { toSave: ExecutiveActRecord[]; added: number; updated: number; skipped: number; invalid: string[] } {
  const existingById = new Map(args.existing.map(act => [act.id, act] as const));
  const toSave: ExecutiveActRecord[] = [];
  const invalid: string[] = [];
  let added = 0;
  let updated = 0;
  let skipped = 0;
  const now = new Date().toISOString();
  for (const incoming of args.incoming) {
    const candidate: ExecutiveActRecord = {
      ...incoming,
      projectId: args.targetProjectId,
      updatedAt: incoming.updatedAt || now,
      createdAt: incoming.createdAt || now,
    };
    const validation = validateExecutiveAct(candidate);
    if (!validation.valid) {
      invalid.push(`Акт № ${candidate.actNumber || candidate.id}: ${validation.errors.join(' ')}`);
      continue;
    }
    const current = existingById.get(candidate.id);
    if (!current) {
      toSave.push(candidate);
      added += 1;
      continue;
    }
    if (candidate.revision > current.revision) {
      toSave.push(candidate);
      updated += 1;
    } else {
      skipped += 1;
    }
  }
  return { toSave, added, updated, skipped, invalid };
}

/* ------------------------------------------------------------------ */
/* Описание API                                                        */
/* ------------------------------------------------------------------ */

/** Документация API для передачи документов ИД во внешние системы заказчика (Markdown). */
export function buildIdExchangeApiDescription(): string {
  return `# API передачи исполнительной документации (Инженерный офис PRO)

Инженерный офис PRO отправляет комплект ИД методом \`POST\` на адрес приёмника,
указанный в разделе «Документы и ПТО → Обмен и интеграция ИД».

## Запрос

- Метод: \`POST\`
- Адрес: URL приёмника из настроек проекта (https)
- Заголовки:
  - \`Content-Type: application/xml; charset=utf-8\` (формат XML) или \`application/json; charset=utf-8\` (формат JSON)
  - \`Authorization: Bearer <токен>\` — если токен задан в настройках
  - \`X-Id-Exchange-Format: 1.0\`
- Тело: пакет обмена ИД (\`IdExchangePackage\` в XML или объект \`id-exchange/1.0\` в JSON)

## Состав XML (\`IdExchangePackage\`)

\`\`\`xml
<IdExchangePackage FormatVersion="1.0" GeneratedAt="…" projectId="…" projectCode="…" projectName="…" objectName="…">
  <Project id="…" code="…" name="…" objectName="…" />
  <Summary readinessPercent="…" status="…" documentsCount="…" actsTotal="…" actsSigned="…" … />
  <Documents>
    <Document key="act:…" category="acts" kind="act" recordId="…" number="…" date="…" title="…" status="…" format="…" pagesEstimate="…" />
  </Documents>
  <Signatures>
    <Act actId="…" actNumber="…" actDate="…" templateId="…" status="…" signedCount="…" totalCount="…" verifyCode="…" qrPayload="…">
      <Party role="developer" signer="…" signed="true" signedDate="…" originalReceived="true" esignCode="ЭП-…" esignValid="true" />
      <Event at="…" action="signed" role="developer" actor="…" comment="…" />
    </Act>
  </Signatures>
</IdExchangePackage>
\`\`\`

## Состав JSON (\`id-exchange/1.0\`)

\`\`\`json
{
  "format": "id-exchange/1.0",
  "generatedAt": "2026-01-01T00:00:00.000Z",
  "project": { "id": "…", "code": "…", "name": "…", "objectName": "…" },
  "summary": { "readinessPercent": 100, "status": "ready", "documentsCount": 10, "actsTotal": 3, "actsSigned": 3 },
  "documents": [{ "key": "act:…", "category": "acts", "number": "№ 1 от 2026-01-01", "title": "…", "status": "Подписано всеми сторонами" }],
  "acts": [{ "actId": "…", "actNumber": "1", "verifyCode": "…", "parties": [{ "role": "developer", "signed": true, "esignCode": "ЭП-…" }] }]
}
\`\`\`

## Ответ приёмника

- \`2xx\` — пакет принят (в журнале отправки сохраняется код ответа);
- иной код или ошибка сети — показывается сообщение, пакет можно отправить повторно.

## Архивный формат PDF/A

Том ИД \`04_PDFA/Том_ИД.pdf\` — PDF 1.4 со встроенным шрифтом LiberationSans,
XMP-метаданными PDF/A-1b (pdfaid:part=1, conformance=B), без шифрования и прозрачности.

## Пакет обмена (.zip)

\`manifest.xml\` — перечень файлов с размерами и SHA-256; \`01_Опись/registry.xml\` и
\`01_Опись/signatures.xml\` — опись и реестр подписей/ЭЦП; \`02_Акты_XML/\` — акты;
\`03_Журналы/\` — ОЖР и ЖВК; \`04_PDFA/\` — том ИД в PDF/A; \`05_Схемы/\` — схемы DWG/DXF.

## CORS

Приёмник должен разрешать запросы с origin приложения
(\`Access-Control-Allow-Origin\`) и метод \`POST\`, а также заголовки \`Authorization\`,
\`Content-Type\`, \`X-Id-Exchange-Format\`.
`;
}
