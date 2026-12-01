import type { DocumentItem } from '@/features/applications/documentItemSchema'
import { boardBehaviour } from '@/features/boards/boardFunctions'
import {
  functionBoardAbbrev,
  functionBoardArticle,
  functionBoardShort,
} from '@/features/packs/vocabulary'

function capitalised(word: string): string {
  return `${word.slice(0, 1).toUpperCase()}${word.slice(1)}`
}

export function statePermitAtFiling(): string {
  return `${capitalised(functionBoardArticle('planning'))} ${functionBoardShort('planning')} or ${functionBoardAbbrev('appeals')} application cannot require a state or federal permit to file. Move this document to before the decision.`
}

export const DUPLICATE_DOCUMENT_KEY = 'duplicate document key'

function cannotRequirePermitsToFile(boardKind: string): boolean {
  return boardBehaviour(boardKind).decidesApplications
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
