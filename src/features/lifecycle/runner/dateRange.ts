import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { townToday } from '@/features/town/today'
import { type CivilDate, compareCivil } from '@/types/civilDate'

export interface DateRange {
  earliestOn: CivilDate | null
  latestOn: CivilDate
}

export async function admissibleRange(
  db: DbOrTx,
  ref: CaseRef,
  now: Date,
  signal: AbortSignal,
): Promise<DateRange> {
  const moves = (await caseTransitionsFor(db, ref)).filter((t) => t.supersededBy === null)
  const earliestOn = moves.reduce<CivilDate | null>((latest, t) => {
    const on = t.effectiveOn as CivilDate
    return latest === null || compareCivil(on, latest) === 1 ? on : latest
  }, null)
  return { earliestOn, latestOn: await townToday(db, now, signal) }
}

export function withinRange(range: DateRange, on: CivilDate): boolean {
  if (compareCivil(on, range.latestOn) === 1) return false
  return range.earliestOn === null || compareCivil(on, range.earliestOn) !== -1
}
