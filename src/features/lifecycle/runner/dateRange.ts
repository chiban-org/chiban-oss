import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { type CaseTransitionRow, caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { townToday } from '@/features/town/today'
import { type CivilDate, compareCivil } from '@/types/civilDate'

export interface DateRange {
  earliestOn: CivilDate | null
  latestOn: CivilDate
}

export interface RangeScope {
  lateEntry: boolean
  unorderedAfter: readonly string[]
}

function isByLaw(t: CaseTransitionRow): boolean {
  return (t.decidedBy as { actor?: string }).actor === 'operation_of_law'
}

export function rangeScopeOf(transition: LifecycleTransition): RangeScope {
  return {
    lateEntry: transition.lateEntry === true,
    unorderedAfter: STEP_TYPES[transition.action.type].unorderedAfter ?? [],
  }
}

function orders(t: CaseTransitionRow, scope: RangeScope): boolean {
  if (t.supersededBy !== null) return false
  if (scope.lateEntry && isByLaw(t)) return false
  return !scope.unorderedAfter.includes(t.stepType)
}

export async function admissibleRange(
  db: DbOrTx,
  ref: CaseRef,
  run: { now: Date; signal: AbortSignal },
  scope: RangeScope = { lateEntry: false, unorderedAfter: [] },
): Promise<DateRange> {
  const latestMove = (await caseTransitionsFor(db, ref))
    .filter((t) => orders(t, scope))
    .reduce<CaseTransitionRow | null>(
      (best, t) => (best === null || t.seq > best.seq ? t : best),
      null,
    )
  const earliestOn = latestMove === null ? null : (latestMove.effectiveOn as CivilDate)
  return { earliestOn, latestOn: await townToday(db, run.now, run.signal) }
}

export function withinRange(range: DateRange, on: CivilDate): boolean {
  if (compareCivil(on, range.latestOn) === 1) return false
  return range.earliestOn === null || compareCivil(on, range.earliestOn) !== -1
}
