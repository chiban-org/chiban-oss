import { and, eq, sql } from 'drizzle-orm'
import { JOB_NAMES } from '@/constants/jobNames'
import type { Tx } from '@/db/client'
import { type CitationRow, citationFinalOrders, citations } from '@/db/schema'
import { writeAudit } from '@/features/audit/writeAudit'
import { recordCitationFine } from '@/features/citations/citationFines'
import { packCitationRule } from '@/features/citations/citationRule'
import { payableFineCents } from '@/features/citations/issueChecks'
import { withStatus } from '@/features/lifecycle/kinds/legacyCategories'
import { addDays, type CivilDate } from '@/types/civilDate'

export interface CitationDefaultSweep {
  entered: string[]
  failures: string[]
}

const SYSTEM_ACTOR = { kind: 'system', job: JOB_NAMES.CLOCKS_DAILY } as const

async function enterDefault(
  tx: Tx,
  citation: CitationRow,
  today: CivilDate,
  signal: AbortSignal,
): Promise<boolean> {
  const [locked] = await tx
    .select()
    .from(citations)
    .where(eq(citations.id, citation.id))
    .for('update')
  if (locked?.status !== 'issued' || !(locked.responseDue.due < today)) return false
  const enteredOn = addDays(locked.responseDue.due, 1)
  const [order] = await tx
    .insert(citationFinalOrders)
    .values({
      citationId: locked.id,
      kind: 'default_no_response',
      enteredOn,
      appealWaived: true,
      appealDue: null,
      enteredBy: null,
    })
    .returning({ id: citationFinalOrders.id })
  await recordCitationFine(
    tx,
    null,
    { citation: locked, amountCents: payableFineCents(locked), imposedOn: enteredOn },
    signal,
  )
  await tx
    .update(citations)
    .set({ ...withStatus('citation', 'final_order'), rowVersion: locked.rowVersion + 1 })
    .where(eq(citations.id, locked.id))
  await writeAudit(
    tx,
    {
      actor: SYSTEM_ACTOR,
      action: 'enforcement.citation_final_order',
      entityType: 'citation',
      entityId: locked.id,
      after: { finalOrderId: order?.id ?? null, kind: 'default_no_response', enteredOn },
    },
    signal,
  )
  return true
}

export async function enterDefaultFinalOrders(
  tx: Tx,
  today: CivilDate,
  signal: AbortSignal,
): Promise<CitationDefaultSweep> {
  signal.throwIfAborted()
  const sweep: CitationDefaultSweep = { entered: [], failures: [] }
  if (packCitationRule() === null) return sweep
  const past = await tx
    .select()
    .from(citations)
    .where(and(eq(citations.status, 'issued'), sql`${citations.responseDue}->>'due' < ${today}`))
  for (const citation of past) {
    try {
      const entered = await tx.transaction((savepoint) =>
        enterDefault(savepoint, citation, today, signal),
      )
      if (entered) sweep.entered.push(citation.id)
    } catch (error) {
      sweep.failures.push(
        `${citation.number}: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }
  return sweep
}
