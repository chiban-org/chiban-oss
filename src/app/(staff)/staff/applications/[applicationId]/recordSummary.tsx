import { StageStrip } from '@/components/layout/StageStrip'
import { applicationChipStatus } from '@/features/applications/chipStatus'
import { offersCompleteness } from '@/features/applications/completenessStep'
import type { WorkPlan } from '@/features/applications/plan/planTypes'
import type { StaffApplicationView } from '@/features/applications/staffApplicationView'
import { type StageInput, stagesFor } from '@/features/applications/stageStrip'
import { overdueCount } from '@/features/clocks/clockSummary'
import type { Status } from '@/features/design/tokens'
import { lateNotice } from '@/features/hearings/noticeDeadlines'

function isLate(view: StaffApplicationView): boolean {
  return overdueCount(view.clocks) > 0 || lateNotice(view.noticeDeadlines) !== null
}

export function headerStatus(view: StaffApplicationView): Status {
  const status = applicationChipStatus(view.status)
  return isLate(view) && status !== 'failed' ? 'overdue' : status
}

function stageInput(view: StaffApplicationView, board: boolean): StageInput {
  return {
    stage: view.stage,
    substep: view.substep,
    board,
    allowsDirectIssue: view.allowsDirectIssue,
    completeness: offersCompleteness(view),
    receivedDate: view.receivedDate,
    completedDate: view.completedDate,
    issuedOn: view.issuedOn,
    overdue: isLate(view),
  }
}

export function StageSummary({
  view,
  sentence,
  board,
}: {
  view: StaffApplicationView
  sentence: string
  board: boolean
}) {
  return (
    <div className="flex flex-col gap-3">
      <p data-slot="status-sentence" className="max-w-[75ch]">
        {sentence}
      </p>
      <StageStrip stages={stagesFor(stageInput(view, board))} />
    </div>
  )
}

export function RecordSummary({
  view,
  plan,
  board,
}: {
  view: StaffApplicationView
  plan: WorkPlan
  board: boolean
}) {
  return <StageSummary view={view} sentence={plan.sentence} board={board} />
}
