import { BlankFormsPanel } from './BlankFormsPanel';
import { AuthorSupervisionPanel } from './AuthorSupervisionPanel';
import { DocTemplatesPanel } from './DocTemplatesPanel';
import { ElementPassportPanel } from './ElementPassportPanel';
import { ExcelBridgePanel } from './ExcelBridgePanel';
import { IdExchangePanel } from './IdExchangePanel';
import { IdKitPanel } from './IdKitPanel';
import { IfcModelPanel } from './IfcModelPanel';
import { InstallLogPanel } from './InstallLogPanel';
import { NoticesPanel } from './NoticesPanel';
import { ObjectReadinessPanel } from './ObjectReadinessPanel';
import { PassportOcrPanel } from './PassportOcrPanel';
import { PhotoFixationPanel } from './PhotoFixationPanel';
import { PlanMarkupPanel } from './PlanMarkupPanel';
import { PprPanel } from './PprPanel';
import { ShiftReportPanel } from './ShiftReportPanel';
import { SigningPanel } from './SigningPanel';
import { TeamSyncPanel } from './TeamSyncPanel';
import { TestReportsPanel } from './TestReportsPanel';
import { TtkKokkPanel } from './TtkKokkPanel';
import { TypicalRemarksPanel } from './TypicalRemarksPanel';
import type { DocTab } from './documentsConfig';

/** Экраны раздела «Документы и ПТО», когда в базе ещё нет ни одного проекта. */
export function DocumentsNoProjectPanels({
  tab,
  screen,
  onNotify,
  onChanged,
}: {
  tab: DocTab | '';
  screen: string;
  onNotify: (message: string) => void;
  onChanged: () => Promise<void> | void;
}) {
  return (
    <>
      {screen === 'ttk-kokk' && (
        <TtkKokkPanel
          project={undefined}
          elements={[]}
          customTemplates={[]}
          kokkList={[]}
          batches={[]}
          geodeticPoints={[]}
          pourLogs={[]}
          attachments={[]}
          onLaunchAosr={() => undefined}
          onNotify={onNotify}
          onChanged={onChanged}
        />
      )}
      {tab === 'id-kit' && (
        <IdKitPanel projectId="" projectName="Проект не выбран" elements={[]} participants={null} onNotify={onNotify} />
      )}
      {tab === 'signing' && (
        <SigningPanel projectId="" projectName="Проект не выбран" onNotify={onNotify} />
      )}
      {tab === 'doc-templates' && (
        <DocTemplatesPanel projectId="" projectName="Проект не выбран" onNotify={onNotify} />
      )}
      {tab === 'id-exchange' && (
        <IdExchangePanel projectId="" projectName="Проект не выбран" elements={[]} onNotify={onNotify} />
      )}
      {tab === 'team-sync' && (
        <TeamSyncPanel projectId="" projectName="Проект не выбран" onNotify={onNotify} />
      )}
      {tab === 'photo' && (
        <PhotoFixationPanel projectId="" projectName="Проект не выбран" elements={[]} levels={[]} onNotify={onNotify} />
      )}
      {tab === 'shift-report' && (
        <ShiftReportPanel
          projectId=""
          projectName="Проект не выбран"
          projects={[]}
          participants={null}
          onSelectProject={() => undefined}
          onNotify={onNotify}
        />
      )}
      {tab === 'readiness' && (
        <ObjectReadinessPanel
          projectName="Проект не выбран"
          elements={[]}
          levels={[]}
          kokkList={[]}
          acts={[]}
          inspections={[]}
          geodeticPoints={[]}
          pourLogs={[]}
          weldingLogs={[]}
          batches={[]}
          workItems={[]}
          acceptances={[]}
          customTemplates={[]}
          onNotify={onNotify}
        />
      )}
      {tab === 'ppr' && (
        <PprPanel
          projectId=""
          projectName="Проект не выбран"
          workItems={[]}
          customTemplates={[]}
          kokkList={[]}
          batches={[]}
          geodeticPoints={[]}
          pourLogs={[]}
          participants={null}
          onNotify={onNotify}
        />
      )}
      {tab === 'blanks' && <BlankFormsPanel onNotify={onNotify} />}
      {tab === 'notices' && (
        <NoticesPanel projectId="" projectName="Проект не выбран" participants={null} onNotify={onNotify} />
      )}
      {tab === 'supervision' && (
        <AuthorSupervisionPanel projectId="" projectName="Проект не выбран" participants={null} onNotify={onNotify} />
      )}
      {tab === 'excel-bridge' && (
        <ExcelBridgePanel projectId="" projectName="Проект не выбран" participants={null} onNotify={onNotify} />
      )}
      {tab === 'plans' && (
        <PlanMarkupPanel projectId="" projectName="Проект не выбран" onNotify={onNotify} />
      )}
      {tab === 'ifc' && (
        <IfcModelPanel projectId="" projectName="Проект не выбран" elements={[]} onNotify={onNotify} />
      )}
      {tab === 'passport-ocr' && (
        <PassportOcrPanel projectId="" projectName="Проект не выбран" elements={[]} onNotify={onNotify} />
      )}
      {tab === 'typical-remarks' && (
        <TypicalRemarksPanel projectId="" projectName="Проект не выбран" elements={[]} onNotify={onNotify} />
      )}
      {tab === 'tests' && (
        <TestReportsPanel projectId="" projectName="Проект не выбран" elements={[]} acts={[]} participants={null} onNotify={onNotify} />
      )}
      {tab === 'install' && (
        <InstallLogPanel
          projectId=""
          projectName="Проект не выбран"
          elements={[]}
          geodeticPoints={[]}
          participants={null}
          onNotify={onNotify}
        />
      )}
      {tab === 'passport' && (
        <ElementPassportPanel
          projectName="Проект не выбран"
          elements={[]}
          selectedElementId=""
          onSelectElement={() => undefined}
          calculations={[]}
          workItems={[]}
          acceptances={[]}
          batches={[]}
          kokkList={[]}
          acts={[]}
          inspections={[]}
          onNotify={onNotify}
        />
      )}
    </>
  );
}
