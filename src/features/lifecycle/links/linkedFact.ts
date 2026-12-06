import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { FactLink } from '@/features/lifecycle/facts/types'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import type { CivilDate } from '@/types/civilDate'
import { type CaseLinkRow, linksOf } from './caseLinks'

async function targetKeyOf(db: DbOrTx, link: CaseLinkRow): Promise<string | null> {
  if (link.targetTransitionId === null) return null
  const [row] = await db
    .select({ key: caseTransitions.transitionKey, supersededBy: caseTransitions.supersededBy })
    .from(caseTransitions)
    .where(eq(caseTransitions.id, link.targetTransitionId))
  return row === undefined || row.supersededBy !== null ? null : row.key
}

export async function linkFactsOf(db: DbOrTx, ref: CaseRef): Promise<FactLink[]> {
  const out: FactLink[] = []
  for (const link of await linksOf(db, ref)) {
    const incoming = link.toKind === ref.kind && link.toId === ref.id
    const other: CaseRef = incoming
      ? { kind: link.fromKind, id: link.fromId }
      : { kind: link.toKind, id: link.toId }
    const row = other.kind === 'application' ? await loadCaseRow(db, other) : null
    out.push({
      kind: link.linkKind,
      direction: incoming ? 'incoming' : 'outgoing',
      endedOn: link.endedOn as CivilDate | null,
      targetTransition: await targetKeyOf(db, link),
      otherState: row?.state ?? null,
      otherCategory: row?.stateCategory ?? null,
      otherEvents: row === null ? [] : (await caseEventsFor(db, other)).map((e) => e.key),
    })
  }
  return out
}
