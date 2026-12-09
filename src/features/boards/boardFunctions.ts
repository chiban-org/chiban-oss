import { AppError, ErrorIds } from '@/constants/errorIds'
import {
  type BoardBehaviour,
  boardBehaviourIn,
  boardTypeForIn,
  boardTypeIn,
  functionKeepsMeetings,
} from '@/features/boards/boardBehaviours'
import { activePack } from '@/features/packs/registry'
import type { BoardFunction, BoardType, UNIQUE_BOARD_FUNCTIONS } from '@/features/packs/schema'

export {
  BOARD_FUNCTION_BEHAVIOUR,
  type BoardBehaviour,
  functionKeepsMeetings,
} from '@/features/boards/boardBehaviours'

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
  return boardTypeIn(packBoardTypes(), kind)
}

export function functionOfBoard(kind: string): BoardFunction {
  return boardType(kind).function
}

export function boardBehaviour(kind: string): BoardBehaviour {
  return boardBehaviourIn(packBoardTypes(), kind)
}

export function requiredBoardTypeFor(fn: (typeof UNIQUE_BOARD_FUNCTIONS)[number]): string {
  const key = boardTypeFor(fn)
  if (key === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, `the pack declares no ${fn} board type`)
  }
  return key
}

export function boardTypeFor(fn: (typeof UNIQUE_BOARD_FUNCTIONS)[number]): string | null {
  return boardTypeForIn(packBoardTypes(), fn)
}
