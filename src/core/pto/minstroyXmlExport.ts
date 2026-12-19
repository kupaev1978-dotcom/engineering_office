import type { Project } from '../projects/model';
import { evaluateConcreteMaturity, type ConcretePourLog } from './concreteMaturity';
import type { FieldInspectionRecord, WeldingLogEntry } from './model';
import type { ExecutiveActRecord } from './acts';
import type { MaterialBatchRecord } from './workLogs';

function escXml(val: string | number | null | undefined): string {
  const s = val == null ? '' : String(val);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isoDateOnly(raw: string | undefined): string {
  if (!raw) return new Date().toISOString().slice(0, 10);
  return raw.slice(0, 10);
}

function parseParticipantFullName(raw: string): { surname: string; name: string; patronymic: string } {
  const parts = raw.trim().split(/\s+/).filter(Boolean);
  return {
    surname: parts[0] || 'Не указано',
    name: parts[1] || 'И.',
    patronymic: parts[2] || '',
  };
}

function participantXml(tag: string, org: string, person: string, basis: string): string {
  const fio = parseParticipantFullName(person);
  return [
    `    <${tag}>`,
    `      <OrganizationName>${escXml(org || 'Не указано')}</OrganizationName>`,
    `      <Representative>`,
    `        <Surname>${escXml(fio.surname)}</Surname>`,
    `        <Name>${escXml(fio.name)}</Name>`,
    `        <Patronymic>${escXml(fio.patronymic)}</Patronymic>`,
    `        <BasisDocument>${escXml(basis || 'Приказ / доверенность')}</BasisDocument>`,
    `      </Representative>`,
    `    </${tag}>`,
  ].join('\n');
}

/**
 * Генератор XML-файла для АОСР / АООК / АОУС / акта геодезии по структуре
 * Приказов Минстроя России от 16.05.2023 № 344/пр и от 02.12.2022 № 1026/пр.
 * Перед передачей в ГСН/ИСУП обязательна валидация по актуальной XSD-схеме Минстроя РФ.
 */
export function buildExecutiveActMinstroyXml(act: ExecutiveActRecord, project?: Project | null): string {
  const isAook = act.templateId === 'aook-344';
  const rootTag = isAook ? 'AookDocument' : 'AosrDocument';
  const schemaType = isAook ? 'AOOK_344pr' : act.templateId === 'aous-344' ? 'AOUS_344pr' : 'AOSR_344pr';
  const objectTitle = act.objectName || project?.name || 'Объект капитального строительства';
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<!-- Сформировано в Инженерный офис PRO (структура по Приказу Минстроя России № 344/пр и № 1026/пр). Проверьте XSD-схемой вашей ИСУП/ГСН. -->`,
    `<${rootTag} SchemaCode="${schemaType}" FormatVersion="2024.1" GeneratedAt="${escXml(new Date().toISOString())}">`,
    `  <DocumentMeta>`,
    `    <ActId>${escXml(act.id)}</ActId>`,
    `    <ActNumber>${escXml(act.actNumber)}</ActNumber>`,
    `    <ActDate>${escXml(isoDateOnly(act.actDate))}</ActDate>`,
    `    <TemplateCode>${escXml(act.templateId)}</TemplateCode>`,
    `    <Status>${escXml(act.status)}</Status>`,
    `    <CopiesCount>${act.copiesCount}</CopiesCount>`,
    `  </DocumentMeta>`,
    `  <CapitalConstructionObject>`,
    `    <ProjectCode>${escXml(project?.code ?? '')}</ProjectCode>`,
    `    <ObjectName>${escXml(objectTitle)}</ObjectName>`,
    `    <Description>${escXml(project?.description ?? '')}</Description>`,
    `    <LocationAxis>${escXml(act.locationAxis || 'В осях проекта')}</LocationAxis>`,
    `  </CapitalConstructionObject>`,
    `  <Participants>`,
    participantXml('Developer', act.developerOrg, act.repDeveloper, act.repDeveloperBasis),
    participantXml('GeneralContractor', act.contractorOrg, act.repContractor, act.repContractorBasis),
    participantXml('ContractorQualityControl', act.contractorOrg, act.repContractorQuality, act.repContractorQualityBasis),
    participantXml('DesignerAuthorSupervision', act.designerOrg, act.repDesigner, act.repDesignerBasis),
    participantXml('WorkExecutor', act.subcontractorOrg || act.contractorOrg, act.repSubcontractor || act.repContractor, act.repSubcontractorBasis || act.repContractorBasis),
    `  </Participants>`,
    `  <ExaminedWorks>`,
    `    <WorkDescription>${escXml(act.workDescription)}</WorkDescription>`,
    `    <ProjectDocumentationRef>${escXml(act.projectDocsRef)}</ProjectDocumentationRef>`,
    `    <MaterialsAndCertificates>${escXml(act.materialsAndCerts)}</MaterialsAndCertificates>`,
    `    <TestsAndExecutiveSurveys>${escXml(act.testingAndSurveys)}</TestsAndExecutiveSurveys>`,
    `    <WorkStartDate>${escXml(isoDateOnly(act.startDate))}</WorkStartDate>`,
    `    <WorkEndDate>${escXml(isoDateOnly(act.endDate))}</WorkEndDate>`,
    `    <ComplianceNorms>${escXml(act.normComplianceRef)}</ComplianceNorms>`,
    `    <NextWorkPermitted>${escXml(act.nextWorkAllowed)}</NextWorkPermitted>`,
    `    <AttachmentsSummary>${escXml(act.attachmentsNote)}</AttachmentsSummary>`,
    `  </ExaminedWorks>`,
    `</${rootTag}>`,
  ];
  return lines.join('\n');
}

/** Генератор XML для Общего журнала работ (ОЖР: разделы контроля, бетонирования, сварки) по Приказу № 1026/пр. */
export function buildOjrMinstroyXml(args: {
  project: Project;
  inspections: readonly FieldInspectionRecord[];
  pourLogs: readonly ConcretePourLog[];
  weldingLogs: readonly WeldingLogEntry[];
}): string {
  const { project, inspections, pourLogs, weldingLogs } = args;
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<!-- ОЖР (структура данных по Приказу Минстроя России № 1026/пр). Проверьте XSD перед подачей в ГСН. -->`,
    `<GeneralWorkJournal SchemaCode="OJR_1026pr" GeneratedAt="${escXml(new Date().toISOString())}">`,
    `  <ObjectInfo>`,
    `    <ProjectId>${escXml(project.id)}</ProjectId>`,
    `    <ProjectCode>${escXml(project.code)}</ProjectCode>`,
    `    <ObjectName>${escXml(project.name)}</ObjectName>`,
    `    <Description>${escXml(project.description)}</Description>`,
    `  </ObjectInfo>`,
    `  <Section3_WorkExecutionAndControl>`,
    ...inspections.map((rec, i) => [
      `    <Record index="${i + 1}" id="${escXml(rec.id)}">`,
      `      <Date>${escXml(isoDateOnly(rec.createdAt))}</Date>`,
      `      <Kind>${escXml(rec.kind)}</Kind>`,
      `      <Title>${escXml(rec.title)}</Title>`,
      `      <LocationAxis>${escXml(rec.locationAxis)}</LocationAxis>`,
      `      <NormativeRef>${escXml(rec.normativeRef)}</NormativeRef>`,
      `      <Status>${escXml(rec.status)}</Status>`,
      `      <Responsible>${escXml(rec.responsible)}</Responsible>`,
      `      <Description>${escXml(rec.description)}</Description>`,
      `    </Record>`,
    ].join('\n')),
    `  </Section3_WorkExecutionAndControl>`,
    `  <SpecialJournal_ConcreteWorks>`,
    ...pourLogs.map((p, i) => {
      const mat = evaluateConcreteMaturity(p);
      return [
        `    <PourRecord index="${i + 1}" id="${escXml(p.id)}">`,
        `      <PourDate>${escXml(isoDateOnly(p.pourDate))}</PourDate>`,
        `      <StructureName>${escXml(p.structureName)}</StructureName>`,
        `      <ConcreteClass>${escXml(p.concreteClass)}</ConcreteClass>`,
        `      <VolumeM3>${p.volumeM3.toFixed(2)}</VolumeM3>`,
        `      <TargetStrengthPct>${p.targetStrengthPercent}</TargetStrengthPct>`,
        `      <EstimatedStrengthPct>${mat.estimatedPercentR28.toFixed(1)}</EstimatedStrengthPct>`,
        `      <MaturityDegHours>${mat.maturityDegHours.toFixed(0)}</MaturityDegHours>`,
        `      <TotalCuringHours>${mat.totalHours.toFixed(1)}</TotalCuringHours>`,
        `    </PourRecord>`,
      ].join('\n');
    }),
    `  </SpecialJournal_ConcreteWorks>`,
    `  <SpecialJournal_WeldingWorks>`,
    ...weldingLogs.map((w, i) => [
      `    <WeldRecord index="${i + 1}" id="${escXml(w.id)}">`,
      `      <Date>${escXml(isoDateOnly(w.weldDate))}</Date>`,
      `      <JointLocation>${escXml(w.jointLocation)}</JointLocation>`,
      `      <SteelGrade>${escXml(w.steelGrade)}</SteelGrade>`,
      `      <Electrode>${escXml(w.electrodeOrWire)}</Electrode>`,
      `      <WelderStamp>${escXml(w.welderStamp)}</WelderStamp>`,
      `      <Method>${escXml(w.inspectionMethod)}</Method>`,
      `      <Result>${escXml(w.result)}</Result>`,
      `    </WeldRecord>`,
    ].join('\n')),
    `  </SpecialJournal_WeldingWorks>`,
    `</GeneralWorkJournal>`,
  ];
  return lines.join('\n');
}

/** Генератор XML для Журнала входного контроля материалов (ЖВК) по ГОСТ 24297 и Приказу № 344/пр. */
export function buildJvkMinstroyXml(args: {
  project: Project;
  batches: readonly MaterialBatchRecord[];
}): string {
  const { project, batches } = args;
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<!-- ЖВК — Журнал входного контроля (ГОСТ 24297-2013, Приказ Минстроя № 344/пр). -->`,
    `<IncomingControlJournal SchemaCode="JVK_344pr" GeneratedAt="${escXml(new Date().toISOString())}">`,
    `  <ObjectInfo>`,
    `    <ProjectId>${escXml(project.id)}</ProjectId>`,
    `    <ProjectCode>${escXml(project.code)}</ProjectCode>`,
    `    <ObjectName>${escXml(project.name)}</ObjectName>`,
    `  </ObjectInfo>`,
    `  <Entries>`,
    ...batches.map((b, i) => [
      `    <MaterialBatch index="${i + 1}" id="${escXml(b.id)}">`,
      `      <DeliveryDate>${escXml(isoDateOnly(b.deliveryDate))}</DeliveryDate>`,
      `      <MaterialName>${escXml(b.materialName)}</MaterialName>`,
      `      <Supplier>${escXml(b.supplier)}</Supplier>`,
      `      <BatchNumber>${escXml(b.batchNumber)}</BatchNumber>`,
      `      <PassportOrTtn>${escXml(b.invoiceRef)}</PassportOrTtn>`,
      `      <Quantity unit="${escXml(b.unitLabel)}">${b.quantity}</Quantity>`,
      `      <TargetClass>${escXml(b.targetClass)}</TargetClass>`,
      `      <ControlStatus>${escXml(b.status)}</ControlStatus>`,
      `      <Cube7dMPa>${b.strength7dMPa ?? ''}</Cube7dMPa>`,
      `      <Cube28dMPa>${b.strength28dMPa ?? ''}</Cube28dMPa>`,
      `      <Note>${escXml(b.note)}</Note>`,
      `    </MaterialBatch>`,
    ].join('\n')),
    `  </Entries>`,
    `</IncomingControlJournal>`,
  ];
  return lines.join('\n');
}
