import type { DocumentItem } from '@/features/applications/documentItemSchema'
import { boardBehaviourIn } from '@/features/boards/boardBehaviours'
import { functionBoardArticleIn, functionBoardWordIn } from '@/features/boards/boardWords'
import type { BoardType } from '@/features/packs/schema'

export type DocumentItemIssue = { index: number; field: 'key' | 'stage'; message: string }

export const DUPLICATE_DOCUMENT_KEY = 'duplicate document key'

function capitalised(word: string): string {
  return `${word.slice(0, 1).toUpperCase()}${word.slice(1)}`
}

export function statePermitAtFilingIn(types: readonly BoardType[]): string {
  const article = capitalised(functionBoardArticleIn(types, 'planning'))
  const planning = functionBoardWordIn(types, 'planning', (t) => t.shortLabel)
  const appeals = functionBoardWordIn(types, 'appeals', (t) => t.abbreviation)
  return `${article} ${planning} or ${appeals} application cannot require a state or federal permit to file. Move this document to before the decision.`
}

export function documentItemIssuesIn(
  types: readonly BoardType[],
  items: readonly DocumentItem[],
  boardKind: string | null,
): DocumentItemIssue[] {
  const out: DocumentItemIssue[] = []
  const seen = new Set<string>()
  items.forEach((item, index) => {
    if (seen.has(item.key)) out.push({ index, field: 'key', message: DUPLICATE_DOCUMENT_KEY })
    seen.add(item.key)
    const boardFiling = boardKind !== null && boardBehaviourIn(types, boardKind).decidesApplications
    if (boardFiling && item.stage === 'to_file' && item.stateOrFederalPermit === true) {
      out.push({ index, field: 'stage', message: statePermitAtFilingIn(types) })
    }
  })
  return out
}
