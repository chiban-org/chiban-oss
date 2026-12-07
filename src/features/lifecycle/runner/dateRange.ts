import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { type CaseTransitionRow, caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import type { LifecycleTransition, ReservedEvent } from '@/features/packs/schema/lifecycle'
import { townToday } from '@/features/town/today'
import { type CivilDate, compareCivil } from '@/types/civilDate'

const RECEIPT_EVENT: ReservedEvent = 'received'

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
  const movedOn = latestMove === null ? null : (latestMove.effectiveOn as CivilDate)
  const latestOn = await townToday(db, run.now, run.signal)
  const received = await receivedOn(db, ref)
  const receiptBound = received === null ? null : earlierOf(received, latestOn)
  return { earliestOn: laterOf(movedOn, receiptBound), latestOn }
}

function earlierOf(a: CivilDate, b: CivilDate): CivilDate {
  return compareCivil(a, b) === 1 ? b : a
}

async function receivedOn(db: DbOrTx, ref: CaseRef): Promise<CivilDate | null> {
  const receipt = (await caseEventsFor(db, ref)).find(
    (e) => e.key === RECEIPT_EVENT && e.source === 'reserved',
  )
  return receipt?.effectiveOn ?? null
}

function laterOf(a: CivilDate | null, b: CivilDate | null): CivilDate | null {
  if (a === null) return b
  if (b === null) return a
  return compareCivil(a, b) === -1 ? b : a
}

export function withinRange(range: DateRange, on: CivilDate): boolean {
  if (compareCivil(on, range.latestOn) === 1) return false
  return range.earliestOn === null || compareCivil(on, range.earliestOn) !== -1
}
