import { createZip, utf8 } from '../../infrastructure/backup/zip';
import type { FieldInspectionRecord } from '../pto/model';
import type { IfcModelRecord } from './model';

const BCF_VERSION = '2.1';

function xmlEscape(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function guid(): string {
  return globalThis.crypto.randomUUID();
}

function normalize3(x: number, y: number, z: number): { x: number; y: number; z: number } {
  const len = Math.hypot(x, y, z) || 1;
  return { x: x / len, y: y / len, z: z / len };
}

function cameraForElement(position: { x: number; y: number; z: number } | null): {
  viewPoint: { x: number; y: number; z: number };
  direction: { x: number; y: number; z: number };
} {
  const base = position ?? { x: 0, y: 0, z: 0 };
  const viewPoint = { x: base.x + 12, y: base.y - 12, z: base.z + 8 };
  const direction = normalize3(base.x - viewPoint.x, base.y - viewPoint.y, base.z - viewPoint.z);
  return { viewPoint, direction };
}

export interface BcfExportResult {
  blob: Blob;
  fileName: string;
  topicsCount: number;
}

/**
 * Экспортирует замечания, привязанные к элементам IFC, в BCF 2.1 (.bcfzip):
 * markup.bcf + viewpoint.bcfv с выделением компонентов по IfcGuid.
 */
export function buildIfcModelBcfZip(args: {
  model: IfcModelRecord;
  inspections: readonly FieldInspectionRecord[];
  now?: string;
}): BcfExportResult {
  const now = args.now ?? new Date().toISOString();
  const topicEntries: Array<{ inspection: FieldInspectionRecord; elementIds: string[]; topicGuid: string }> = [];
  const inspectionById = new Map(args.inspections.map(record => [record.id, record]));
  for (const element of args.model.elements) {
    for (const inspectionId of element.inspectionIds) {
      const inspection = inspectionById.get(inspectionId);
      if (!inspection) continue;
      let topic = topicEntries.find(entry => entry.inspection.id === inspection.id);
      if (!topic) {
        topic = { inspection, elementIds: [], topicGuid: guid() };
        topicEntries.push(topic);
      }
      if (element.globalId && !topic.elementIds.includes(element.globalId)) topic.elementIds.push(element.globalId);
    }
  }
  if (topicEntries.length === 0) {
    throw new Error('Нет замечаний, привязанных к элементам IFC: BCF-экспорт нечего выгружать.');
  }

  const statusLabels: Record<string, string> = {
    open: 'Open',
    in_progress: 'InProgress',
    resolved: 'Resolved',
    verified: 'Closed',
  };

  const markupParts: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<Markup xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="markup.xsd">`,
    '  <Header>',
    '    <Files>',
    `      <File IfcProject="" IfcSpatialStructureElement="" isExternal="true">`,
    `        <Filename>${xmlEscape(args.model.fileName)}</Filename>`,
    `        <Date>${xmlEscape(args.model.importedAt || now)}</Date>`,
    '      </File>',
    '    </Files>',
    '  </Header>',
  ];
  for (const topic of topicEntries) {
    const inspection = topic.inspection;
    markupParts.push(
      `  <Topic Guid="${topic.topicGuid}" TopicType="Issue" TopicStatus="${statusLabels[inspection.status] ?? 'Open'}">`,
      `    <Title>${xmlEscape(inspection.title)}</Title>`,
      '    <Priority>Normal</Priority>',
      `    <Index>${topicEntries.indexOf(topic) + 1}</Index>`,
      `    <CreationDate>${xmlEscape(inspection.createdAt || now)}</CreationDate>`,
      '    <CreationAuthor>Engineering Office PRO</CreationAuthor>',
      `    <ModifiedDate>${xmlEscape(inspection.updatedAt || now)}</ModifiedDate>`,
      '    <ModifiedAuthor>Engineering Office PRO</ModifiedAuthor>',
      `    <Description>${xmlEscape([inspection.description, inspection.locationAxis, inspection.normativeRef].filter(Boolean).join('\n'))}</Description>`,
    );
    if (inspection.responsible.trim()) markupParts.push(`    <AssignedTo>${xmlEscape(inspection.responsible.trim())}</AssignedTo>`);
    if (inspection.dueDate) markupParts.push(`    <DueDate>${xmlEscape(`${inspection.dueDate}T00:00:00`)}</DueDate>`);
    markupParts.push('  </Topic>');
  }

  const entries = [
    {
      path: 'bcf.version',
      data: utf8.encode(`<?xml version="1.0" encoding="UTF-8"?>
<Version VersionId="${BCF_VERSION}" xsi:noNamespaceSchemaLocation="version.xsd" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <DetailedVersion>${BCF_VERSION}</DetailedVersion>
</Version>`),
    },
  ];

  for (const topic of topicEntries) {
    const viewpointGuid = guid();
    const element = args.model.elements.find(item => topic.elementIds.includes(item.globalId)) ?? null;
    const camera = cameraForElement(element?.placement ?? null);
    markupParts.push(
      `  <Viewpoints Guid="${viewpointGuid}">`,
      `    <Viewpoint>${topic.topicGuid}/viewpoint.bcfv</Viewpoint>`,
      '    <Index>0</Index>',
      '  </Viewpoints>',
    );
    const componentsXml = [
      '      <Components>',
      '        <Selection>',
      ...topic.elementIds.map(ifcGuid => `          <Component IfcGuid="${xmlEscape(ifcGuid)}"/>`),
      '        </Selection>',
      '        <ViewSetupHints SpacesVisible="false" SpaceBoundariesVisible="false" OpeningsVisible="false"/>',
      '      </Components>',
    ].join('\n');
    const viewpointXml = `<?xml version="1.0" encoding="UTF-8"?>
<VisualizationInfo Guid="${viewpointGuid}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="visinfo.xsd">
${componentsXml}
  <PerspectiveCamera>
    <CameraViewPoint><X>${camera.viewPoint.x.toFixed(3)}</X><Y>${camera.viewPoint.y.toFixed(3)}</Y><Z>${camera.viewPoint.z.toFixed(3)}</Z></CameraViewPoint>
    <CameraDirection><X>${camera.direction.x.toFixed(6)}</X><Y>${camera.direction.y.toFixed(6)}</Y><Z>${camera.direction.z.toFixed(6)}</Z></CameraDirection>
    <CameraUpVector><X>0</X><Y>0</Y><Z>1</Z></CameraUpVector>
    <FieldOfView>60</FieldOfView>
    <AspectRatio>1.7</AspectRatio>
  </PerspectiveCamera>
</VisualizationInfo>`;
    entries.push({ path: `${topic.topicGuid}/viewpoint.bcfv`, data: utf8.encode(viewpointXml) });
  }
  markupParts.push('</Markup>');
  entries.splice(1, 0, { path: 'markup.bcf', data: utf8.encode(markupParts.join('\n')) });

  const bytes = createZip(entries);
  const safeName = (args.model.name || 'model').replace(/[^\p{L}\p{N}-]+/gu, '_') || 'model';
  return {
    blob: new Blob([bytes], { type: 'application/zip' }),
    fileName: `${safeName}.bcfzip`,
    topicsCount: topicEntries.length,
  };
}
