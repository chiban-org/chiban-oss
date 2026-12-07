import { and, eq, gte, inArray, isNull, ne } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseHolds, clocks } from '@/db/schema'
import { loadPack } from '@/features/packs/loadPack'
import type { HoldKind } from '@/features/packs/schema'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { holdKindOf } from './holdKindRules'

type HoldRow = typeof caseHolds.$inferSelect

const UNENDED = ['running', 'overdue', 'stopped'] as const

async function otherOpenHolds(tx: Tx, hold: HoldRow): Promise<HoldRow[]> {
  return await tx
    .select()
    .from(caseHolds)
    .where(
      and(
        eq(caseHolds.caseKind, hold.caseKind),
        eq(caseHolds.caseId, hold.caseId),
        isNull(caseHolds.releasedOn),
        ne(caseHolds.id, hold.id),
      ),
    )
}

export async function endEpisodeLimitClocks(
  tx: Tx,
  hold: HoldRow,
  kind: HoldKind | null,
  releasedBy: string | null,
): Promise<void> {
  const rules = (kind?.releaseOn?.clockElapses ?? []).filter((r) => releasedBy !== `clock:${r}`)
  if (rules.length === 0) return
  const episode = await tx
    .select()
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, hold.caseKind),
        eq(clocks.caseId, hold.caseId),
        inArray(clocks.ruleKey, rules),
        inArray(clocks.status, [...UNENDED]),
        gte(clocks.startDate, hold.placedOn),
      ),
    )
  if (episode.length === 0) return
  const pack = loadPack()
  const others = await otherOpenHolds(tx, hold)
  for (const clock of episode) {
    const stillReleases = others.some(
      (h) =>
        holdKindOf(pack, h.holdKind)?.releaseOn?.clockElapses?.includes(clock.ruleKey) === true &&
        compareCivil(h.placedOn as CivilDate, clock.startDate as CivilDate) !== 1,
    )
    if (stillReleases) continue
    await tx
      .update(clocks)
      .set({ status: 'superseded', supersededReason: 'cancelled_by_event' })
      .where(eq(clocks.id, clock.id))
  }
}
