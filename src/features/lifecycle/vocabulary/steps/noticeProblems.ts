import type { DbOrTx } from '@/db/client'
import {
  type NoticeVocabulary,
  noticeEvents,
  noticeProblem,
} from '@/features/lifecycle/steps/vocabulary/noticeParams'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import type { CivilDate } from '@/types/civilDate'
import type { VocabularyMove, VocabularyProblem } from '../types'

async function latestDates(db: DbOrTx, move: VocabularyMove, keys: readonly string[]) {
  const dates: Record<string, CivilDate> = {}
  for (const event of await caseEventsFor(db, move.case)) {
    if (keys.includes(event.key)) dates[event.key] = event.effectiveOn
  }
  return dates
}

export async function noticeProblems(
  db: DbOrTx,
  move: VocabularyMove,
): Promise<VocabularyProblem[]> {
  const params = move.transition.action as NoticeVocabulary & { type: string }
  if (params.type !== 'notice' || move.payload === null) return []
  const keys = noticeEvents(params)
  if (keys.length === 0 && params.publications === undefined) return []
  const code = noticeProblem(params, move.payload, await latestDates(db, move, keys))
  return code === null ? [] : [{ code, as: 'payload_invalid' }]
}
