import { meetingIsAhead } from '@/features/applications/boardRequirements'
import type { MeetingDeadline } from '@/features/applications/meetingDeadline'
import type { PlanActionKind } from '@/features/applications/workPlanTypes'
import { functionOfBoard } from '@/features/boards/boardFunctions'
import type { BoardPanelData } from '@/features/boards/panelData'
import { DecisionSection } from './boardDecisionSection'
import { MeetingForm, ScheduleHearingForm, VoteFormBody } from './boardForms'
import { CostSection, DeterminationSection, ListSection } from './boardPanelSections'
import { ReceiptSection } from './receiptSection'

function voteSummary(data: BoardPanelData, rejectOnly: boolean): string {
  if (rejectOnly) return 'Record that the board did not accept it'
  return functionOfBoard(data.boardKind) === 'planning'
    ? 'Record the completeness vote'
    : 'Open the hearing'
}

export function VoteForm({
  data,
  rejectOnly = false,
}: {
  data: BoardPanelData
  rejectOnly?: boolean
}) {
  return (
    <details>
      <summary>{voteSummary(data, rejectOnly)}</summary>
      <VoteFormBody data={data} rejectOnly={rejectOnly} />
    </details>
  )
}

const FILING_STATES: readonly string[] = ['draft', 'submitted']

function acceptanceSummary(data: BoardPanelData, hearings: readonly string[]): string {
  const planning = functionOfBoard(data.boardKind) === 'planning'
  if (!planning && hearings.length > 0)
    return 'The hearings are listed under Hearings and decisions.'
  if (data.acceptanceText === null || functionOfBoard(data.boardKind) === 'appeals') {
    return planning ? 'No acceptance meeting is set.' : 'No hearing is scheduled.'
  }
  return `${planning ? 'Acceptance meeting' : 'Hearing meeting'}: ${data.acceptanceText}.`
}

interface Hosted {
  hosted: ReadonlySet<PlanActionKind>
}

interface Reconciled {
  deadline: MeetingDeadline | null
  voteBlocked: boolean
}

function AcceptanceSection({
  data,
  hearings,
  hosted,
  deadline,
  voteBlocked,
}: { data: BoardPanelData; hearings: string[] } & Hosted & Reconciled) {
  const planning = functionOfBoard(data.boardKind) === 'planning'
  const oneStep = functionOfBoard(data.boardKind) === 'appeals'
  const open = data.canRecord && data.state === 'submitted'
  const voteReady = !oneStep && data.acceptanceMeetingId !== null && !meetingIsAhead(data)
  const MeetingPick = oneStep ? ScheduleHearingForm : MeetingForm
  return (
    <section aria-label={planning ? 'Acceptance' : 'Hearing'}>
      <h3>{planning ? 'Filing and acceptance' : 'Hearing'}</h3>
      <p>
        {acceptanceSummary(data, hearings)}
        {data.hasFilingLead && FILING_STATES.includes(data.state)
          ? ' The application must be filed before the deadline shown on the clocks.'
          : ''}
      </p>
      {open && !hosted.has('set_board_meeting') ? (
        <MeetingPick data={data} deadline={deadline} />
      ) : null}
      {open && voteReady && !hosted.has('record_board_vote') ? (
        <VoteForm data={data} rejectOnly={voteBlocked} />
      ) : null}
    </section>
  )
}

export function BoardPanel({
  data,
  hearings,
  hosted = new Set(),
  deadline = null,
  voteBlocked = false,
}: { data: BoardPanelData; hearings: string[] } & Partial<Hosted> & Partial<Reconciled>) {
  return (
    <section aria-label="Board" id="board">
      <h2>{data.boardName}</h2>
      {data.missingBoard === null ? null : <p role="alert">{data.missingBoard}</p>}
      <AcceptanceSection
        data={data}
        hearings={hearings}
        hosted={hosted}
        deadline={deadline}
        voteBlocked={voteBlocked}
      />
      <DeterminationSection
        data={data}
        formElsewhere={hosted.has('record_board_regional_impact')}
      />
      <ListSection data={data} />
      <CostSection data={data} />
      {data.receipt === null ? null : <ReceiptSection data={data.receipt} today={data.today} />}
      <DecisionSection data={data} />
    </section>
  )
}
