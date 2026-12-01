import type { DocumentItem } from '@/features/applications/documentItemSchema'
import { functionOfBoard } from '@/features/boards/boardFunctions'
import { functionBoardAbbrev, functionBoardShort } from '@/features/packs/vocabulary'

export function statePermitAtFiling(): string {
  return `A ${functionBoardShort('planning')} or ${functionBoardAbbrev('appeals')} application cannot require a state or federal permit to file. Move this document to before the decision.`
}

export const DUPLICATE_DOCUMENT_KEY = 'duplicate document key'

function cannotRequirePermitsToFile(boardKind: string): boolean {
  const fn = functionOfBoard(boardKind)
  return fn === 'planning' || fn === 'appeals'
}

export function documentItemIssues(
  items: readonly DocumentItem[],
  boardKind: string | null,
): { index: number; field: 'key' | 'stage'; message: string }[] {
  const out: { index: number; field: 'key' | 'stage'; message: string }[] = []
  const seen = new Set<string>()
  items.forEach((item, index) => {
    if (seen.has(item.key)) out.push({ index, field: 'key', message: DUPLICATE_DOCUMENT_KEY })
    seen.add(item.key)
    const boardFiling = boardKind !== null && cannotRequirePermitsToFile(boardKind)
    if (boardFiling && item.stage === 'to_file' && item.stateOrFederalPermit === true) {
      out.push({ index, field: 'stage', message: statePermitAtFiling() })
    }
  })
  return out
}
