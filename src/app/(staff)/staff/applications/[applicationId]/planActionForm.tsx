import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { meetingDeadline } from '@/features/applications/meetingDeadline'
import { hasBoardClassification, moveTask } from '@/features/applications/moveTasks'
import type { PlanAction } from '@/features/applications/workPlanTypes'
import type { BoardPanelData } from '@/features/boards/panelData'
import type { CasePanelView } from '@/features/lifecycle/panel/casePanelView'
import type { PanelMove } from '@/features/lifecycle/panel/panelMoves'
import { BoardRegionalForm, MeetingForm, ScheduleHearingForm, VoteFormBody } from './boardForms'
import { CodeEditionForm, RegionalDeterminationForm } from './buildingForms'
import { endingConfirm } from './endingMoves'
import { IssueCertificateForm } from './inspectionsPanel'
import { RecordResultLink } from './inspectorSections'
import { LicenseCheckForm } from './licensePanel'
import { endsApplication, MoveForm } from './nextStepCard'
import type { RecordPanelsInput } from './panelSet'
import { MarkCompleteForm } from './panels'
import { PaymentForm } from './paymentControls'
import { draftAbutterList } from './planAbilities'
import { AssignReviewerForm, offeredReviewers } from './reviewersPanel'
import { RoutedMoveForm } from './routedMoveForm'

export type PlanFormInput = Pick<
  RecordPanelsInput,
  'view' | 'records' | 'payments' | 'board' | 'due' | 'inspections' | 'license' | 'hearings'
> & { caseSections?: { panel: CasePanelView } | null }

function panelMove(input: PlanFormInput, transitionKey: string) {
  return input.caseSections?.panel.moves.find((m) => m.transitionKey === transitionKey) ?? null
}

function boardSummary(kind: 'set_board_meeting' | 'record_board_vote', zoning: boolean): string {
  if (kind === 'set_board_meeting') return zoning ? 'Schedule the hearing' : 'Set the meeting'
  return zoning ? 'Open the hearing' : 'Record the completeness vote'
}

export function actionSummary(action: PlanAction, input: PlanFormInput): string {
  switch (action.kind) {
    case 'assign_reviewer':
      return 'Assign a reviewer'
    case 'mark_complete':
      return 'Mark complete'
    case 'record_code_edition':
      return 'Record the code edition'
    case 'record_regional_impact':
      return 'Record a determination'
    case 'record_payment':
      return 'Take a payment'
    case 'set_board_meeting':
    case 'record_board_vote':
      return boardSummary(
        action.kind,
        input.board !== null && input.board.acceptance !== 'board_vote',
      )
    case 'record_board_regional_impact':
      return 'Record the regional impact determination'
    case 'open_abutter_list':
      return 'Open the draft abutter list'
    case 'record_inspection_result':
      return 'Record the inspection result'
    case 'take_inspection_request':
      return requestLabel(action)
    case 'issue_certificate':
      return 'Issue the certificate of occupancy'
    case 'record_license_check':
      return 'Record the license check'
    case 'move':
      return action.transitionKey === undefined
        ? moveTask(action.to, hasBoardClassification(input.view.classification))
        : (panelMove(input, action.transitionKey)?.label ?? action.transitionKey)
  }
}

function lookOf(input: PlanFormInput, move: PanelMove, task: string | undefined, ends: boolean) {
  if (task === undefined) return { primary: false }
  if (ends) {
    return { primary: false, task, ending: endingConfirm(move.label, input.view.number, task) }
  }
  return move.hints.length === 0 ? { primary: true, task } : { primary: false }
}

function PanelMoveForm({
  input,
  transitionKey,
  task,
  ends,
}: {
  input: PlanFormInput
  transitionKey: string
  task: string | undefined
  ends: boolean
}) {
  const panel = input.caseSections?.panel
  const move = panelMove(input, transitionKey)
  if (panel === undefined || move === null) return null
  return (
    <RoutedMoveForm
      input={{ ...input, panel }}
      move={move}
      look={lookOf(input, move, task, ends)}
    />
  )
}

function requestLabel(action: Extract<PlanAction, { kind: 'take_inspection_request' }>): string {
  return action.reinspect === undefined
    ? 'Take the final inspection request'
    : 'Take the final reinspection request'
}

function TakeRequestLink({
  action,
  number,
  variant,
}: {
  action: Extract<PlanAction, { kind: 'take_inspection_request' }>
  number: string
  variant: Variant
}) {
  const asked = action.reinspect === undefined ? '&final=1' : `&reinspect=${action.reinspect}`
  return (
    <Button asChild variant={variant} className="self-start">
      <Link href={`/staff/inspections?number=${encodeURIComponent(number)}${asked}`}>
        {requestLabel(action)}
      </Link>
    </Button>
  )
}

type Variant = 'default' | 'outline'

function BoardActionForm({
  kind,
  board,
  clocks,
  variant,
}: {
  kind: 'set_board_meeting' | 'record_board_vote' | 'record_board_regional_impact'
  board: BoardPanelData
  clocks: PlanFormInput['view']['clocks']
  variant: Variant
}) {
  const staffAccepts = board.acceptance === 'staff'
  if (staffAccepts && (kind === 'set_board_meeting' || kind === 'record_board_vote')) return null
  if (kind === 'set_board_meeting' && board.acceptance !== 'board_vote') {
    return (
      <ScheduleHearingForm
        data={board}
        deadline={meetingDeadline(clocks, board)}
        variant={variant}
      />
    )
  }
  if (kind === 'set_board_meeting') {
    return <MeetingForm data={board} deadline={meetingDeadline(clocks, board)} variant={variant} />
  }
  if (kind === 'record_board_vote') return <VoteFormBody data={board} variant={variant} />
  return <BoardRegionalForm data={board} variant={variant} />
}

function OpenDraftList({ board, variant }: { board: BoardPanelData; variant: Variant }) {
  const draft = draftAbutterList(board)
  if (draft === null) return null
  return (
    <Button asChild variant={variant} className="self-start">
      <Link
        href={`/staff/abutters/${draft.id}`}
      >{`Open version ${draft.version} to issue it`}</Link>
    </Button>
  )
}

function MoveAction({
  action,
  input,
  variant,
  task,
}: {
  action: Extract<PlanAction, { kind: 'move' }>
  input: PlanFormInput
  variant: Variant
  task: string | undefined
}) {
  if (action.transitionKey !== undefined) {
    return (
      <PanelMoveForm
        input={input}
        transitionKey={action.transitionKey}
        task={task}
        ends={action.ends === true}
      />
    )
  }
  const { view } = input
  return (
    <MoveForm
      view={view}
      to={action.to}
      label={moveTask(action.to, hasBoardClassification(view.classification))}
      variant={endsApplication(action.to) ? 'destructive' : variant}
    />
  )
}

export function PlanActionForm({
  action,
  input,
  primary,
  task,
}: {
  action: PlanAction
  input: PlanFormInput
  primary: boolean
  task?: string
}) {
  const variant: Variant = primary ? 'default' : 'outline'
  const { view, records, payments, board, due } = input
  switch (action.kind) {
    case 'assign_reviewer':
      return (
        <AssignReviewerForm
          applicationId={view.id}
          offered={offeredReviewers(records.reviewers, records.choices)}
          variant={variant}
        />
      )
    case 'mark_complete':
      return <MarkCompleteForm view={view} variant={variant} />
    case 'record_code_edition':
      return <CodeEditionForm view={view} variant={variant} />
    case 'record_regional_impact':
      return <RegionalDeterminationForm view={view} variant={variant} />
    case 'record_payment':
      return payments === null ? null : <PaymentForm payments={payments} variant={variant} />
    case 'set_board_meeting':
    case 'record_board_vote':
    case 'record_board_regional_impact':
      return board === null ? null : (
        <BoardActionForm kind={action.kind} board={board} clocks={view.clocks} variant={variant} />
      )
    case 'open_abutter_list':
      return board === null ? null : <OpenDraftList board={board} variant={variant} />
    case 'record_inspection_result':
      return due == null ? null : <RecordResultLink due={due} />
    case 'take_inspection_request':
      return <TakeRequestLink action={action} number={view.number} variant={variant} />
    case 'issue_certificate':
      return (
        <IssueCertificateForm
          applicationId={view.id}
          rowVersion={input.inspections.rowVersion}
          today={input.inspections.today}
          variant={variant}
        />
      )
    case 'record_license_check':
      return input.license == null ? null : (
        <LicenseCheckForm data={input.license} variant={variant} />
      )
    case 'move':
      return (
        <MoveAction
          action={action}
          input={input}
          variant={variant}
          task={primary ? task : undefined}
        />
      )
  }
}
