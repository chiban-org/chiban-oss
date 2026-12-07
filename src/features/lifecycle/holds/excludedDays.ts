import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseHolds, clockPauses } from '@/db/schema'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { unionDays } from './holdPause'

export interface KindPause {
  holdKind: string
  from: CivilDate
  to: CivilDate
}

const later = (a: CivilDate, b: CivilDate) => (compareCivil(a, b) === 1 ? a : b)
const earlier = (a: CivilDate, b: CivilDate) => (compareCivil(a, b) === -1 ? a : b)

export function excludedDaysOf(pauses: readonly KindPause[]): Record<string, number> {
  const byKind = new Map<string, KindPause[]>()
  for (const pause of pauses)
    byKind.set(pause.holdKind, [...(byKind.get(pause.holdKind) ?? []), pause])
  return Object.fromEntries([...byKind].map(([kind, spans]) => [kind, unionDays(spans)]))
}

export async function excludedDaysByKind(
  db: DbOrTx,
  clockId: string,
  until: CivilDate,
): Promise<Record<string, number>> {
  const rows = await db
    .select({
      holdKind: caseHolds.holdKind,
      placedOn: caseHolds.placedOn,
      pausedOn: clockPauses.pausedOn,
      resumedOn: clockPauses.resumedOn,
    })
    .from(clockPauses)
    .innerJoin(caseHolds, eq(caseHolds.id, clockPauses.holdId))
    .where(eq(clockPauses.clockId, clockId))
  return excludedDaysOf(
    rows.map((r) => ({
      holdKind: r.holdKind,
      from: later(r.pausedOn as CivilDate, r.placedOn as CivilDate),
      to: earlier((r.resumedOn ?? until) as CivilDate, until),
    })),
  )
}
