import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications, caseTransitions } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CaseFactLink } from '@/features/lifecycle/facts/caseFacts'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { loadPack } from '@/features/packs/loadPack'
import { shapeOf } from '@/features/packs/schema/linkKindFields'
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

async function numberOf(db: DbOrTx, other: CaseRef): Promise<string | null> {
  if (other.kind !== 'application') return null
  const [row] = await db
    .select({ number: applications.number })
    .from(applications)
    .where(eq(applications.id, other.id))
  return row?.number ?? null
}

export async function linkFactsOf(db: DbOrTx, ref: CaseRef): Promise<CaseFactLink[]> {
  const kinds = new Map((loadPack().linkKinds ?? []).map((k) => [k.key, k]))
  const out: CaseFactLink[] = []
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
      shape: shapeOf(kinds.get(link.linkKind) ?? {}),
      otherNumber: await numberOf(db, other),
    })
  }
  return out
}
