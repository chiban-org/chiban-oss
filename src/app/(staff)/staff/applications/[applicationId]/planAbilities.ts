import type { ApplicationStage } from '@/features/applications/applicationStage'
import { meetingIsAhead } from '@/features/applications/boardRequirements'
import type { PlanActionKind } from '@/features/applications/plan/planTypes'
import type { BoardPanelData } from '@/features/boards/panelData'
import { codeEditionEditable, regionalImpactEditable } from './buildingForms'
import type { RecordPanelsInput } from './panelSet'
import { completenessApplies } from './panels'
import { mayRecordPayment } from './paymentControls'
import { atIntake, mayAssignReviewers } from './recordStage'
import { offeredReviewers } from './reviewersPanel'

export function draftAbutterList(board: BoardPanelData): BoardPanelData['lists'][number] | null {
  if (!board.canOpenLists) return null
  return board.lists.find((list) => list.draft) ?? null
}

function boardAbilities(board: BoardPanelData | null, stage: ApplicationStage): PlanActionKind[] {
  if (board === null) return []
  const filing = board.canRecord && atIntake(stage)
  return [
    ...(filing ? (['set_board_meeting'] as const) : []),
    ...(filing && board.acceptanceMeetingId !== null && !meetingIsAhead(board)
      ? (['record_board_vote'] as const)
      : []),
    ...(board.canDetermine ? (['record_board_regional_impact'] as const) : []),
    ...(draftAbutterList(board) === null ? [] : (['open_abutter_list'] as const)),
  ]
}

export function abilitiesOf(input: RecordPanelsInput): Set<PlanActionKind> {
  const { view, records, payments, board } = input
  const assign =
    records.canAssign &&
    mayAssignReviewers(view.stage) &&
    offeredReviewers(records.reviewers, records.choices).length > 0
  const granted: [PlanActionKind, boolean][] = [
    ['assign_reviewer', assign],
    ['mark_complete', records.canMarkComplete && completenessApplies(view)],
    ['record_code_edition', codeEditionEditable(view)],
    ['record_regional_impact', regionalImpactEditable(view)],
    ['record_payment', mayRecordPayment(payments)],
    ['record_inspection_result', input.due != null],
    ['take_inspection_request', input.inspections.canSchedule && input.inspections.takesRequests],
    ['issue_certificate', input.inspections.certificateReady],
    ['record_license_check', input.license?.canRecord === true],
  ]
  return new Set([
    ...granted.filter(([, allowed]) => allowed).map(([kind]) => kind),
    ...boardAbilities(board, view.stage),
  ])
}
