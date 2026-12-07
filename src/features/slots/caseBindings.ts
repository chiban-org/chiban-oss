import { and, asc, desc, eq, gt, isNull, lte, or } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { slotBindings } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CivilDate } from '@/types/civilDate'

export type SlotBindingRow = typeof slotBindings.$inferSelect

function ofCase(ref: CaseRef, slot: string) {
  return and(
    eq(slotBindings.caseKind, ref.kind),
    eq(slotBindings.caseId, ref.id),
    eq(slotBindings.slotKey, slot),
  )
}

export async function bindingInForce(
  db: DbOrTx,
  ref: CaseRef,
  slot: string,
  on: CivilDate,
): Promise<SlotBindingRow | null> {
  const [row] = await db
    .select()
    .from(slotBindings)
    .where(
      and(
        ofCase(ref, slot),
        lte(slotBindings.boundOn, on),
        or(isNull(slotBindings.endedOn), gt(slotBindings.endedOn, on)),
      ),
    )
    .orderBy(desc(slotBindings.boundOn), desc(slotBindings.createdAt))
    .limit(1)
  return row ?? null
}

export async function currentBinding(
  db: DbOrTx,
  ref: CaseRef,
  slot: string,
): Promise<SlotBindingRow | null> {
  const [row] = await db
    .select()
    .from(slotBindings)
    .where(and(ofCase(ref, slot), isNull(slotBindings.endedOn)))
    .orderBy(desc(slotBindings.boundOn), desc(slotBindings.createdAt))
    .limit(1)
  return row ?? null
}

export async function bindingById(db: DbOrTx, id: string): Promise<SlotBindingRow | null> {
  const [row] = await db.select().from(slotBindings).where(eq(slotBindings.id, id))
  return row ?? null
}

export async function bindingsOfCase(db: DbOrTx, ref: CaseRef): Promise<SlotBindingRow[]> {
  return await db
    .select()
    .from(slotBindings)
    .where(and(eq(slotBindings.caseKind, ref.kind), eq(slotBindings.caseId, ref.id)))
    .orderBy(asc(slotBindings.boundOn), asc(slotBindings.createdAt))
}

export async function bindingHistory(
  db: DbOrTx,
  ref: CaseRef,
  slot: string,
): Promise<SlotBindingRow[]> {
  return await db
    .select()
    .from(slotBindings)
    .where(ofCase(ref, slot))
    .orderBy(asc(slotBindings.boundOn), asc(slotBindings.createdAt))
}
