import { and, count, eq, isNull, or } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseEvents, caseTransitions } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { type CountFact, eventOf, stepTypeOf } from '@/features/lifecycle/facts/vocabulary/count'
import { linksOf } from '@/features/lifecycle/links/caseLinks'

export interface CountData {
  n: number
}

export function liveMove() {
  return and(isNull(caseTransitions.supersededBy), isNull(caseTransitions.supersededAt))
}

async function liveEvents(db: DbOrTx, ref: CaseRef, event: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(caseEvents)
    .leftJoin(caseTransitions, eq(caseTransitions.id, caseEvents.sourceId))
    .where(
      and(
        eq(caseEvents.caseKind, ref.kind),
        eq(caseEvents.caseId, ref.id),
        eq(caseEvents.eventKey, event),
        or(isNull(caseTransitions.id), liveMove()),
      ),
    )
  return row?.n ?? 0
}

async function liveSteps(db: DbOrTx, ref: CaseRef, stepType: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, ref.kind),
        eq(caseTransitions.caseId, ref.id),
        eq(caseTransitions.stepType, stepType),
        liveMove(),
      ),
    )
  return row?.n ?? 0
}

async function linkedCases(db: DbOrTx, ref: CaseRef, kinds?: string[]): Promise<CaseRef[]> {
  const out = new Map<string, CaseRef>()
  for (const link of await linksOf(db, ref)) {
    if (link.endedOn !== null || (kinds !== undefined && !kinds.includes(link.linkKind))) continue
    const outgoing = link.fromKind === ref.kind && link.fromId === ref.id
    const other: CaseRef = outgoing
      ? { kind: link.toKind, id: link.toId }
      : { kind: link.fromKind, id: link.fromId }
    out.set(`${other.kind}:${other.id}`, other)
  }
  out.delete(`${ref.kind}:${ref.id}`)
  return [...out.values()]
}

export async function loadCount(db: DbOrTx, ref: CaseRef, fact: CountFact): Promise<CountData> {
  const cases = fact.scope === 'case' ? [ref] : [ref, ...(await linkedCases(db, ref, fact.links))]
  const event = eventOf(fact)
  const step = stepTypeOf(fact) ?? ''
  let n = 0
  for (const one of cases) {
    n += event !== null ? await liveEvents(db, one, event) : await liveSteps(db, one, step)
  }
  return { n }
}
