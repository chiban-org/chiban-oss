import { and, eq, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseDisclosures } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CivilDate } from '@/types/civilDate'

export type DisclosureSource = 'override' | 'rule'

export interface LiveDisclosure {
  id: string
  disclosed: boolean
  ground: string | null
}

export async function liveDisclosure(
  db: DbOrTx,
  ref: CaseRef,
  source: DisclosureSource,
): Promise<LiveDisclosure | null> {
  const [row] = await db
    .select({
      id: caseDisclosures.id,
      disclosed: caseDisclosures.disclosed,
      ground: caseDisclosures.ground,
    })
    .from(caseDisclosures)
    .where(
      and(
        eq(caseDisclosures.caseKind, ref.kind),
        eq(caseDisclosures.caseId, ref.id),
        eq(caseDisclosures.source, source),
        isNull(caseDisclosures.supersededAt),
      ),
    )
  return row ?? null
}

export async function replaceDisclosure(
  db: DbOrTx,
  ref: CaseRef,
  next: {
    source: DisclosureSource
    disclosed: boolean
    ground: string | null
    decidedBy: string | null
    decidedOn: CivilDate
  },
  now: Date,
): Promise<void> {
  const live = await liveDisclosure(db, ref, next.source)
  if (live !== null) {
    await db
      .update(caseDisclosures)
      .set({ supersededAt: now })
      .where(eq(caseDisclosures.id, live.id))
  }
  await db.insert(caseDisclosures).values({
    caseKind: ref.kind,
    caseId: ref.id,
    source: next.source,
    disclosed: next.disclosed,
    ground: next.ground,
    decidedBy: next.decidedBy,
    decidedOn: next.decidedOn,
    recordedAt: now,
  })
}

export async function supersedeDisclosure(
  db: DbOrTx,
  ref: CaseRef,
  source: DisclosureSource,
  now: Date,
): Promise<void> {
  await db
    .update(caseDisclosures)
    .set({ supersededAt: now })
    .where(
      and(
        eq(caseDisclosures.caseKind, ref.kind),
        eq(caseDisclosures.caseId, ref.id),
        eq(caseDisclosures.source, source),
        isNull(caseDisclosures.supersededAt),
      ),
    )
}
