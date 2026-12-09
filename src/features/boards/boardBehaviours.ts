import { AppError, ErrorIds } from '@/constants/errorIds'
import type { BoardFunction, BoardType, UNIQUE_BOARD_FUNCTIONS } from '@/features/packs/schema'

export interface BoardBehaviour {
  decidesApplications: boolean
  holdsHearings: boolean
  hasFilingLead: boolean
  uniquePerTown: boolean
  acceptanceBeforeHearing: boolean
  hearsAppeals: boolean
  publishesNoticeByDefault: boolean
  approvalsReadGranted: boolean
  keepsMeetings: boolean
  holdsCitationHearings: boolean
  sortOrder: number
}

export const BOARD_FUNCTION_BEHAVIOUR: Readonly<Record<BoardFunction, BoardBehaviour>> = {
  planning: {
    decidesApplications: true,
    holdsHearings: true,
    hasFilingLead: true,
    uniquePerTown: true,
    acceptanceBeforeHearing: true,
    hearsAppeals: false,
    publishesNoticeByDefault: false,
    approvalsReadGranted: false,
    keepsMeetings: true,
    holdsCitationHearings: false,
    sortOrder: 0,
  },
  appeals: {
    decidesApplications: true,
    holdsHearings: true,
    hasFilingLead: false,
    uniquePerTown: true,
    acceptanceBeforeHearing: false,
    hearsAppeals: true,
    publishesNoticeByDefault: true,
    approvalsReadGranted: true,
    keepsMeetings: true,
    holdsCitationHearings: false,
    sortOrder: 1,
  },
  advisory: {
    decidesApplications: false,
    holdsHearings: false,
    hasFilingLead: false,
    uniquePerTown: false,
    acceptanceBeforeHearing: false,
    hearsAppeals: false,
    publishesNoticeByDefault: false,
    approvalsReadGranted: false,
    keepsMeetings: true,
    holdsCitationHearings: false,
    sortOrder: 2,
  },
  legislative: {
    decidesApplications: true,
    holdsHearings: false,
    hasFilingLead: false,
    uniquePerTown: true,
    acceptanceBeforeHearing: false,
    hearsAppeals: false,
    publishesNoticeByDefault: false,
    approvalsReadGranted: false,
    keepsMeetings: false,
    holdsCitationHearings: false,
    sortOrder: 3,
  },
  enforcement: {
    decidesApplications: false,
    holdsHearings: false,
    hasFilingLead: false,
    uniquePerTown: true,
    acceptanceBeforeHearing: false,
    hearsAppeals: false,
    publishesNoticeByDefault: false,
    approvalsReadGranted: false,
    keepsMeetings: true,
    holdsCitationHearings: true,
    sortOrder: 4,
  },
}

export function functionKeepsMeetings(fn: BoardFunction): boolean {
  return BOARD_FUNCTION_BEHAVIOUR[fn].keepsMeetings
}

export function boardTypeIn(types: readonly BoardType[], kind: string): BoardType {
  const found = types.find((t) => t.key === kind)
  if (found === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `board type ${kind} is not declared by the pack`)
  }
  return found
}

export function boardBehaviourIn(types: readonly BoardType[], kind: string): BoardBehaviour {
  return BOARD_FUNCTION_BEHAVIOUR[boardTypeIn(types, kind).function]
}

export function boardTypeForIn(
  types: readonly BoardType[],
  fn: (typeof UNIQUE_BOARD_FUNCTIONS)[number],
): string | null {
  return types.find((t) => t.function === fn)?.key ?? null
}
