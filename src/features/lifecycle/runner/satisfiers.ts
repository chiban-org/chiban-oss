import type { FactEvent } from '@/features/lifecycle/facts/types'
import type { SatisfiedBy } from '@/features/packs/schema/rules'
import type { CivilDate } from '@/types/civilDate'

function firstCounted(events: readonly FactEvent[], key: string, after: number): FactEvent | null {
  return events.find((e) => e.key === key && e.seq > after) ?? null
}

export function satisfiedOn(
  by: SatisfiedBy | undefined,
  events: readonly FactEvent[],
  startedByEventSeq: number | null,
): CivilDate | null {
  if (by === undefined) return null
  const after = startedByEventSeq ?? 0
  if (Array.isArray(by)) {
    return events.find((e) => e.seq > after && by.includes(e.key))?.effectiveOn ?? null
  }
  const firsts = by.allOf.map((key) => firstCounted(events, key, after))
  if (firsts.some((e) => e === null)) return null
  const last = (firsts as FactEvent[]).reduce((a, b) => (b.seq > a.seq ? b : a))
  return last.effectiveOn
}
