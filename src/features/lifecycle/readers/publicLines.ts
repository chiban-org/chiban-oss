import type { DbOrTx } from '@/db/client'
import { liveMovesOf, transitionOf } from '@/features/lifecycle/readers/outcomeMoves'
import { publicTextOf } from '@/features/lifecycle/readers/publicText'
import type { CivilDate } from '@/types/civilDate'

export async function publicLines(db: DbOrTx, applicationId: string): Promise<string[]> {
  const live = await liveMovesOf(db, { kind: 'application', id: applicationId })
  if (live === null) return []
  return [...live.rows]
    .sort((a, b) => a.effectiveOn.localeCompare(b.effectiveOn) || a.seq - b.seq)
    .flatMap((row) => {
      const transition = transitionOf(live.lifecycle, row.transitionKey)
      const text =
        transition === undefined
          ? null
          : publicTextOf(transition, row.outcome, row.effectiveOn as CivilDate)
      return text === null ? [] : [text]
    })
}
