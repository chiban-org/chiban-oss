import { boardTypeForIn, boardTypeIn } from '@/features/boards/boardBehaviours'
import type { BoardType, UNIQUE_BOARD_FUNCTIONS } from '@/features/packs/schema'

export type UniqueFunction = (typeof UNIQUE_BOARD_FUNCTIONS)[number]

const FUNCTION_FALLBACK: Readonly<Record<UniqueFunction, string>> = {
  planning: 'Planning board',
  appeals: 'Appeals board',
}

export function functionBoardWordIn(
  types: readonly BoardType[],
  fn: UniqueFunction,
  pick: (type: BoardType) => string,
): string {
  const key = boardTypeForIn(types, fn)
  return key === null ? FUNCTION_FALLBACK[fn] : pick(boardTypeIn(types, key))
}

export function functionBoardArticleIn(
  types: readonly BoardType[],
  fn: UniqueFunction,
): 'a' | 'an' {
  const key = boardTypeForIn(types, fn)
  return key === null ? 'a' : boardTypeIn(types, key).article
}
