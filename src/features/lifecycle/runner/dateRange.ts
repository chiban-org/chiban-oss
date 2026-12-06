import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { type CaseTransitionRow, caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { townToday } from '@/features/town/today'
import { type CivilDate, compareCivil } from '@/types/civilDate'

export interface DateRange {
  earliestOn: CivilDate | null
  latestOn: CivilDate
}

function isByLaw(t: CaseTransitionRow): boolean {
  return (t.decidedBy as { actor?: string }).actor === 'operation_of_law'
}

export async function admissibleRange(
  db: DbOrTx,
  ref: CaseRef,
  now: Date,
  signal: AbortSignal,
  lateEntry = false,
): Promise<DateRange> {
  const latestMove = (await caseTransitionsFor(db, ref))
    .filter((t) => t.supersededBy === null && (!lateEntry || !isByLaw(t)))
    .reduce<CaseTransitionRow | null>(
      (best, t) => (best === null || t.seq > best.seq ? t : best),
      null,
    )
  const earliestOn = latestMove === null ? null : (latestMove.effectiveOn as CivilDate)
  return { earliestOn, latestOn: await townToday(db, now, signal) }
}

export function withinRange(range: DateRange, on: CivilDate): boolean {
  if (compareCivil(on, range.latestOn) === 1) return false
  return range.earliestOn === null || compareCivil(on, range.earliestOn) !== -1
}
