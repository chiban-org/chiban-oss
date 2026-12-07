import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { boards } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import { bindingsOfCase } from '@/features/slots/caseBindings'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import type { CaseFactContext } from './caseFacts'

export interface SlotFact {
  slot: string
  boundBy: 'town' | 'party_election' | 'agreement'
  boardType: string | null
  legalEffect: string | null
  boundOn: CivilDate
  endedOn: CivilDate | null
}

export type SlotFacts = readonly SlotFact[]

function inForce(fact: SlotFact, on: CivilDate | null): boolean {
  if (on === null) return fact.endedOn === null
  return (
    compareCivil(fact.boundOn, on) <= 0 &&
    (fact.endedOn === null || compareCivil(fact.endedOn, on) === 1)
  )
}

export function slotHolds(
  ctx: CaseFactContext,
  when: Extract<FactCondition, { fact: 'slot' }>,
): boolean {
  const on = ctx.moveOn ?? ctx.today
  const binding = (ctx.slots ?? []).filter((f) => f.slot === when.slot && inForce(f, on)).at(-1)
  if (binding === undefined) return false
  if (when.boundBy !== undefined && binding.boundBy !== when.boundBy) return false
  if (when.boardType !== undefined && binding.boardType !== when.boardType) return false
  return when.legalEffect === undefined || binding.legalEffect === when.legalEffect
}

export async function slotFactsOf(
  db: DbOrTx,
  ref: CaseRef,
  _signal: AbortSignal,
): Promise<SlotFacts | undefined> {
  const rows = await bindingsOfCase(db, ref)
  if (rows.length === 0) return undefined
  const facts: SlotFact[] = []
  for (const row of rows) {
    const [board] =
      row.boardId === null
        ? []
        : await db.select({ kind: boards.kind }).from(boards).where(eq(boards.id, row.boardId))
    facts.push({
      slot: row.slotKey,
      boundBy: row.source,
      boardType: board?.kind ?? null,
      legalEffect: row.legalEffect,
      boundOn: row.boundOn as CivilDate,
      endedOn: row.endedOn as CivilDate | null,
    })
  }
  return facts
}
