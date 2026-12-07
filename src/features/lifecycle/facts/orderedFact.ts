import { and, eq, isNull, or } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseLinks } from '@/db/schema'
import { getPublished } from '@/features/config/store'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import type { OrderingSlot } from '@/features/packs/schema/slots'
import { type StateCategory, TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'
import type { OrderingSlotsBody } from '@/features/slots/slotSettings'
import type { CaseFactContext } from './caseFacts'

export interface OrderedFact {
  slot: string
  satisfied: boolean
}

export type OrderedFacts = readonly OrderedFact[]

const SETTLED: readonly StateCategory[] = ['decided', 'active', ...TERMINAL_CATEGORIES]

export function orderedHolds(
  ctx: CaseFactContext,
  when: Extract<FactCondition, { fact: 'ordered' }>,
): boolean {
  return ctx.ordered?.find((o) => o.slot === when.slot)?.satisfied ?? true
}

async function linkedCases(db: DbOrTx, ref: CaseRef, linkKind: string): Promise<CaseRef[]> {
  const rows = await db
    .select()
    .from(caseLinks)
    .where(
      and(
        eq(caseLinks.linkKind, linkKind),
        isNull(caseLinks.endedOn),
        or(
          and(eq(caseLinks.fromKind, ref.kind), eq(caseLinks.fromId, ref.id)),
          and(eq(caseLinks.toKind, ref.kind), eq(caseLinks.toId, ref.id)),
        ),
      ),
    )
  return rows.map((r) =>
    r.fromKind === ref.kind && r.fromId === ref.id
      ? { kind: r.toKind, id: r.toId }
      : { kind: r.fromKind, id: r.fromId },
  )
}

async function slotSatisfied(
  db: DbOrTx,
  ref: CaseRef,
  slot: OrderingSlot,
  mustPrecede: readonly string[],
): Promise<boolean> {
  const lifecyclesBefore = slot.reviewKinds
    .filter((r) => mustPrecede.includes(r.key))
    .map((r) => r.lifecycle)
  for (const other of await linkedCases(db, ref, slot.linkKind)) {
    const row = await loadCaseRow(db, other)
    if (row === null || row.lifecycleKey === null) continue
    if (!lifecyclesBefore.includes(row.lifecycleKey)) continue
    if (!SETTLED.includes(row.stateCategory)) return false
  }
  return true
}

export async function orderedFactsOf(
  db: DbOrTx,
  ref: CaseRef,
  signal: AbortSignal,
): Promise<OrderedFacts | undefined> {
  const slots = loadPack().orderingSlots ?? []
  if (slots.length === 0) return undefined
  const own = await loadCaseRow(db, ref)
  if (own === null || own.lifecycleKey === null) return undefined
  const published = await getPublished(db, 'ordering_slots', 'default', signal)
  const constraints = (published?.body as OrderingSlotsBody | undefined)?.constraints ?? []
  const facts: OrderedFact[] = []
  for (const slot of slots) {
    const mine = slot.reviewKinds.filter((r) => r.lifecycle === own.lifecycleKey).map((r) => r.key)
    const before = constraints
      .filter((c) => c.slot === slot.key && mine.includes(c.after))
      .map((c) => c.before)
    facts.push({
      slot: slot.key,
      satisfied: before.length === 0 || (await slotSatisfied(db, ref, slot, before)),
    })
  }
  return facts
}
