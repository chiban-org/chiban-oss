import { loadPack } from '@/features/packs/loadPack'

const MOVE_TASKS: ReadonlyMap<string, string> = new Map([
  ['under_review', 'Start the review'],
  ['decided', 'Record the decision'],
  ['issued', 'Issue the permit'],
  ['closed', 'Close the permit'],
  ['denied', 'Deny the application'],
  ['withdrawn', 'Withdraw the application'],
])

const STAFF_MOVE_TASKS: ReadonlyMap<string, string> = new Map([
  ['decided', 'Approve the application'],
])

const BOARD_MOVE_TASKS: ReadonlyMap<string, string> = new Map([
  ['issued', 'Mark the approval in effect'],
])

export function moveTask(to: string, board: boolean): string {
  const own = (board ? BOARD_MOVE_TASKS : STAFF_MOVE_TASKS).get(to)
  return own ?? MOVE_TASKS.get(to) ?? to
}

export function hasBoardClassification(classification: string | null | undefined): boolean {
  return loadPack().classifications.find((c) => c.key === classification)?.boardKind != null
}
