import type { Tx } from '@/db/client'
import { anchoredStartDate } from '@/features/lifecycle/clockAnchor'
import type { FactContext } from '@/features/lifecycle/facts/types'
import type { CaseEventRow } from '@/features/lifecycle/store/events'
import type { ClockRule } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export interface ClockStart {
  startDate: CivilDate
  startAt: Date | null
}

export function clockStartFor(
  _tx: Tx,
  rule: ClockRule,
  event: CaseEventRow,
  ctx: FactContext,
  _signal: AbortSignal,
): Promise<ClockStart> {
  return Promise.resolve({
    startDate: anchoredStartDate(rule, ctx.events, event.effectiveOn),
    startAt: null,
  })
}
