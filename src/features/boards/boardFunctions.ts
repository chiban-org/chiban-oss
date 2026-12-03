import { AppError, ErrorIds } from '@/constants/errorIds'
import { activePack } from '@/features/packs/registry'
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

export function boardsKeepingMeetings<T extends { boardFunction: BoardFunction }>(
  rows: readonly T[],
): T[] {
  return rows.filter((row) => functionKeepsMeetings(row.boardFunction))
}

export function packBoardTypes(): readonly BoardType[] {
  return activePack().manifest.boardTypes
}

export function isPackBoardKind(kind: string): boolean {
  return packBoardTypes().some((t) => t.key === kind)
}

export function boardType(kind: string): BoardType {
  const found = packBoardTypes().find((t) => t.key === kind)
  if (found === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `board type ${kind} is not declared by the pack`)
  }
  return found
}

export function functionOfBoard(kind: string): BoardFunction {
  return boardType(kind).function
}

export function boardBehaviour(kind: string): BoardBehaviour {
  return BOARD_FUNCTION_BEHAVIOUR[functionOfBoard(kind)]
}

export function requiredBoardTypeFor(fn: (typeof UNIQUE_BOARD_FUNCTIONS)[number]): string {
  const key = boardTypeFor(fn)
  if (key === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, `the pack declares no ${fn} board type`)
  }
  return key
}

export function boardTypeFor(fn: (typeof UNIQUE_BOARD_FUNCTIONS)[number]): string | null {
  return packBoardTypes().find((t) => t.function === fn)?.key ?? null
}
