import { meetingIsAhead } from '@/features/applications/boardRequirements'
import type { MeetingDeadline } from '@/features/applications/meetingDeadline'
import type { PlanActionKind } from '@/features/applications/workPlanTypes'
import type { BoardPanelData } from '@/features/boards/panelData'
import { DecisionSection } from './boardDecisionSection'
import { MeetingForm, ScheduleHearingForm, VoteFormBody } from './boardForms'
import { CostSection, DeterminationSection, ListSection } from './boardPanelSections'
import { ReceiptSection } from './receiptSection'

function voteSummary(data: BoardPanelData, rejectOnly: boolean): string {
  if (rejectOnly) return 'Record that the board did not accept it'
  return data.acceptance === 'board_vote' ? 'Record the completeness vote' : 'Open the hearing'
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
  const planning = data.acceptance === 'board_vote'
  if (!planning) {
    return hearings.length > 0
      ? 'The hearings are listed under Hearings and decisions.'
      : 'No hearing is scheduled.'
  }
  if (data.acceptanceText === null) return 'No acceptance meeting is set.'
  return `Acceptance meeting: ${data.acceptanceText}.`
}

interface Hosted {
  hosted: ReadonlySet<PlanActionKind>
}

interface Reconciled {
  deadline: MeetingDeadline | null
  voteBlocked: boolean
}

function staffAcceptanceSummary(data: BoardPanelData, hearings: readonly string[]): string {
  if (data.state === 'submitted') {
    return 'Staff accept this application by marking it complete. The hearing is scheduled after that.'
  }
  return hearings.length > 0
    ? 'The hearings are listed under Hearings and decisions.'
    : 'No hearing is scheduled.'
}

function StaffAcceptanceSection({ data, hearings }: { data: BoardPanelData; hearings: string[] }) {
  return (
    <section aria-label="Hearing">
      <h3>Hearing</h3>
      <p>{staffAcceptanceSummary(data, hearings)}</p>
    </section>
  )
}

function AcceptanceSection({
  data,
  hearings,
  hosted,
  deadline,
  voteBlocked,
}: { data: BoardPanelData; hearings: string[] } & Hosted & Reconciled) {
  if (data.acceptance === 'staff') return <StaffAcceptanceSection data={data} hearings={hearings} />
  const planning = data.acceptance === 'board_vote'
  const oneStep = !planning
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
