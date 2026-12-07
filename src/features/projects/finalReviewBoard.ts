import { isPackBoardKind } from '@/features/boards/boardFunctions'
import type { FormField } from '@/features/forms/formSchema'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'

export const FINAL_REVIEW_BOARD_FIELD = 'final_review_board'

export function boardOfPayload(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) return null
  const board: unknown = (payload as Record<string, unknown>)[FINAL_REVIEW_BOARD_FIELD]
  return typeof board === 'string' && isPackBoardKind(board) ? board : null
}

export function offersBoard(transition: LifecycleTransition, board: string): boolean {
  const fields = (transition.action as { extraFields?: FormField[] }).extraFields ?? []
  const field = fields.find((f) => f.key === FINAL_REVIEW_BOARD_FIELD)
  if (field === undefined) return false
  return field.options === undefined || field.options.some((o) => o.value === board)
}
