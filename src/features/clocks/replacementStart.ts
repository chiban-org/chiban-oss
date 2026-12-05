import type { DbOrTx } from '@/db/client'
import type { clocks } from '@/db/schema'
import { clockApplicationId } from '@/features/clocks/clockOwner'
import type { NewClockInput } from '@/features/clocks/createClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadFactContext } from '@/features/lifecycle/facts/loadContext'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import type { CivilDate } from '@/types/civilDate'

type ReplacedClock = typeof clocks.$inferSelect

export type ReplacementStart = Pick<NewClockInput, 'startedByEventSeq' | 'factContext'>

export async function replacementStart(
  db: DbOrTx,
  clock: ReplacedClock,
  signal: AbortSignal,
): Promise<ReplacementStart> {
  const cycle =
    clock.startedByEventSeq === null ? {} : { startedByEventSeq: clock.startedByEventSeq }
  const ref: CaseRef = { kind: 'application', id: clockApplicationId(clock) }
  const row = await loadCaseRow(db, ref)
  if (row === null || row.lifecycleKey === null) return cycle
  const ctx = await loadFactContext(db, ref, signal)
  return { ...cycle, factContext: { ...ctx, moveOn: clock.startDate as CivilDate } }
}
