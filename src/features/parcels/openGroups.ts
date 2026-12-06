import type { Role } from '@/constants/roles'
import type { EnforcementStatus, InspectionStatus } from '@/db/schema'
import { boardBehaviour, isPackBoardKind } from '@/features/boards/boardFunctions'
import { VALIDITY_LABELS, type VarianceValidity } from '@/features/decisions/recordingRequired'
import type { Status } from '@/features/design/tokens'
import type { DecisionOutcome } from '@/features/packs/schema'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { rehearingWords } from '@/features/packs/vocabulary'

export const OPEN_GROUPS = [
  'case',
  'permit_review',
  'board_review',
  'permit_to_issue',
  'permit_suspended',
  'permit_in_force',
  'board_in_force',
  'inspection_scheduled',
  'inspection_requested',
  'draft',
] as const

export type OpenGroup = (typeof OPEN_GROUPS)[number]

const IN_FORCE: readonly OpenGroup[] = ['permit_in_force', 'board_in_force']

export function isInForce(group: OpenGroup): boolean {
  return IN_FORCE.includes(group)
}

export interface ApplicationStanding {
  state: string
  stateCategory: StateCategory
  suspended: boolean
  board: boolean
  approved: boolean
}

const IN_REVIEW: readonly StateCategory[] = ['intake', 'open']

function decidedGroup(board: boolean, approved: boolean): OpenGroup {
  if (!board) return 'permit_to_issue'
  return approved ? 'board_in_force' : 'board_review'
}

export function applicationOpenGroup({
  state,
  stateCategory,
  suspended,
  board,
  approved,
}: ApplicationStanding): OpenGroup | null {
  if (state === 'draft') return 'draft'
  if (IN_REVIEW.includes(stateCategory)) return board ? 'board_review' : 'permit_review'
  if (stateCategory === 'decided') return decidedGroup(board, approved)
  if (stateCategory === 'active') {
    if (suspended) return 'permit_suspended'
    return board ? 'board_in_force' : 'permit_in_force'
  }
  return null
}

const OPEN_CASE: readonly EnforcementStatus[] = [
  'intake',
  'investigating',
  'violation_found',
  'order_issued',
  'in_court',
]

export function caseOpenGroup(status: EnforcementStatus): OpenGroup | null {
  return OPEN_CASE.includes(status) ? 'case' : null
}

const FAILED_CASE: readonly EnforcementStatus[] = ['violation_found', 'order_issued', 'in_court']

export function caseChip(status: EnforcementStatus): Status {
  return FAILED_CASE.includes(status) ? 'failed' : 'neutral'
}

export function inspectionOpenGroup(status: InspectionStatus): OpenGroup | null {
  if (status === 'requested') return 'inspection_requested'
  return status === 'scheduled' ? 'inspection_scheduled' : null
}

export const APPROVING_OUTCOMES: readonly DecisionOutcome[] = [
  'approved',
  'approved_with_conditions',
]

function outcomeWords(): Map<DecisionOutcome, { label: string; chip: Status }> {
  return new Map([
    ['approved', { label: 'Approved', chip: 'passed' }],
    ['approved_with_conditions', { label: 'Approved with conditions', chip: 'passed' }],
    ['denied', { label: 'Denied', chip: 'failed' }],
    ['rehearing_granted', { label: `${rehearingWords().capitalised} granted`, chip: 'neutral' }],
    ['rehearing_denied', { label: `${rehearingWords().capitalised} denied`, chip: 'neutral' }],
  ])
}

const VALIDITY_WORDS = new Map<VarianceValidity, { label: string; chip: Status }>([
  ['pending_recording', { label: VALIDITY_LABELS.pending_recording, chip: 'neutral' }],
  ['void', { label: VALIDITY_LABELS.void, chip: 'failed' }],
])

export function decisionOutcome(
  outcome: DecisionOutcome,
  boardKind: string | null,
  validity: VarianceValidity = 'not_required',
): { label: string; chip: Status } {
  const unrecorded = VALIDITY_WORDS.get(validity)
  if (unrecorded !== undefined && APPROVING_OUTCOMES.includes(outcome)) return unrecorded
  const words = outcomeWords().get(outcome) ?? { label: 'Decided', chip: 'neutral' }
  if (
    boardKind === null ||
    !isPackBoardKind(boardKind) ||
    !boardBehaviour(boardKind).approvalsReadGranted ||
    !APPROVING_OUTCOMES.includes(outcome)
  ) {
    return words
  }
  return { ...words, label: words.label.replace('Approved', 'Granted') }
}

export type ParcelView = 'office' | 'field'

export function parcelViewFor(roles: readonly Role[]): ParcelView {
  return roles.includes('inspector') && !roles.includes('staff') ? 'field' : 'office'
}
