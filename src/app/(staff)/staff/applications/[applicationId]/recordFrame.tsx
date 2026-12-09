import type { ReactNode } from 'react'
import { PageHeader } from '@/components/layout/PageHeader'
import { RecordLayout } from '@/components/layout/RecordLayout'
import { SeePublicLink } from '@/components/SeePublicLink'
import { StatusChip } from '@/components/StatusChip'
import { BalanceDueNotice } from '@/components/staff/BalanceDueNotice'
import { hasBoardClassification } from '@/features/applications/moveTasks'
import type { WorkPlan } from '@/features/applications/plan/planTypes'
import { applicationStatusText } from '@/features/applications/statusText'
import { applicationPublicHref } from '@/features/publicSite/publicHref'
import { ApplicationFacts, ApplicationRail, StatusStrip } from './applicationRail'
import { DoThisNow } from './doThisNow'
import type { DueInspection } from './dueInspection'
import { EndingMoves } from './endingMoves'
import { LettersToMail } from './lettersToMail'
import { MunicipalitiesPanel } from './municipalitiesPanel'
import type { LoadedPage } from './pageData'
import type { applicationPanels } from './panelSet'
import { mayAddToRecord } from './recordStage'
import { headerStatus, RecordSummary } from './recordSummary'
import { RequirementsList } from './requirementsList'
import { ResponsibleStaff } from './responsibleStaff'

export type ReadyPage = LoadedPage & { due: DueInspection | null }

export function RecordFrame({
  ready,
  plan,
  parts,
  caseView,
}: {
  ready: ReadyPage
  plan: WorkPlan
  parts: ReturnType<typeof applicationPanels>
  caseView: ReactNode
}) {
  const { view, balanceNotices, correction, amend } = ready
  const origin = { legacyNumber: ready.legacyNumber, intake: ready.intake }
  const status = (
    <StatusChip
      status={headerStatus(view)}
      label={applicationStatusText(
        view.status,
        view.substep,
        view.substeps,
        hasBoardClassification(view.classification),
      )}
    />
  )
  const notice = <BalanceDueNotice notices={balanceNotices} />
  const responsibleData = {
    ...ready.responsible,
    canManage: ready.responsible.canManage && mayAddToRecord(view.stage),
  }
  const responsible = <ResponsibleStaff applicationId={view.id} data={responsibleData} />
  const endings =
    (plan.endings ?? []).length === 0 ? null : (
      <EndingMoves
        view={view}
        endings={plan.endings ?? []}
        panel={ready.caseSections?.panel ?? null}
      />
    )
  return (
    <main>
      <PageHeader
        kicker={view.typeLabel}
        title={view.number}
        status={status}
        lead={view.projectTitle}
        summary={<RecordSummary view={view} plan={plan} board={ready.board !== null} />}
        actions={
          <SeePublicLink
            href={applicationPublicHref({ ...view, withheld: ready.publicWithheld })}
          />
        }
      />
      {view.resubmissionWarning === null ? null : <p role="note">{view.resubmissionWarning}</p>}
      <RecordLayout
        rail={
          <ApplicationRail
            view={view}
            plan={plan}
            notice={notice}
            correction={correction}
            amend={amend}
            endings={endings}
          />
        }
        railFooter={<ApplicationFacts view={view} origin={origin} responsible={responsible} />}
        strip={
          <StatusStrip
            view={view}
            plan={plan}
            notice={notice}
            origin={origin}
            correction={correction}
            amend={amend}
            responsible={responsible}
            endings={endings}
          />
        }
        empty={parts.empty}
        history={parts.history}
      >
        <DoThisNow plan={plan} input={ready} />
        <RequirementsList plan={plan} input={ready} />
        <LettersToMail data={ready.letters} />
        {caseView}
        <MunicipalitiesPanel data={ready.municipalities} />
        {parts.filled}
      </RecordLayout>
    </main>
  )
}
