import {
  type DocumentItemIssue,
  documentItemIssuesIn,
  statePermitAtFilingIn,
} from '@/features/applications/documentItemChecks'
import type { DocumentItem } from '@/features/applications/documentItemSchema'
import { packBoardTypes } from '@/features/boards/boardFunctions'

export { DUPLICATE_DOCUMENT_KEY } from '@/features/applications/documentItemChecks'

export function statePermitAtFiling(): string {
  return statePermitAtFilingIn(packBoardTypes())
}

export function documentItemIssues(
  items: readonly DocumentItem[],
  boardKind: string | null,
): DocumentItemIssue[] {
  return documentItemIssuesIn(packBoardTypes(), items, boardKind)
}
