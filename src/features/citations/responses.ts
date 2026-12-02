import { eq } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { type CitationRow, citations } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { recordCitationFine } from '@/features/citations/citationFines'
import { payableFineCents } from '@/features/citations/issueChecks'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type CitationResponseError =
  | 'forbidden'
  | 'not_found'
  | 'not_open'
  | 'before_issue'
  | 'future_date'
  | 'late'
  | 'default_fine_paid'

export interface CitationResponseInput {
  citationId: string
  kind: 'paid' | 'hearing_requested'
  receivedOn: CivilDate
}

async function lockCitation(tx: Tx, id: string): Promise<CitationRow | null> {
  const [row] = await tx.select().from(citations).where(eq(citations.id, id)).for('update')
  return row ?? null
}

async function applyResponse(
  tx: Tx,
  actor: Actor,
  citation: CitationRow,
  input: CitationResponseInput,
  signal: AbortSignal,
): Promise<void> {
  await tx
    .update(citations)
    .set({
      status: input.kind,
      responseKind: input.kind,
      responseReceivedOn: input.receivedOn,
      rowVersion: citation.rowVersion + 1,
    })
    .where(eq(citations.id, citation.id))
  if (input.kind === 'paid') {
    await recordCitationFine(
      tx,
      actor,
      { citation, amountCents: payableFineCents(citation), imposedOn: input.receivedOn },
      signal,
    )
  }
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'enforcement.citation_response',
      entityType: 'citation',
      entityId: citation.id,
      after: { kind: input.kind, receivedOn: input.receivedOn },
    },
    signal,
  )
}

export async function recordCitationResponse(
  db: Db,
  actor: Actor,
  input: CitationResponseInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ supersededFinalOrderId: string | null }, CitationResponseError>> {
  signal.throwIfAborted()
  if (!(await requireCapability(db, actor.userId, 'enforcement.manage', signal)).ok) {
    return err('forbidden')
  }
  return await transactionResult(db, async (tx: Tx) => {
    const citation = await lockCitation(tx, input.citationId)
    if (citation === null) return err('not_found')
    if (citation.status !== 'issued') return err('not_open')
    if (input.receivedOn < citation.issuedOn) return err('before_issue')
    if (input.receivedOn > (await townToday(tx, now, signal))) return err('future_date')
    if (input.receivedOn > citation.responseDue.due) return err('late')
    await applyResponse(tx, actor, citation, input, signal)
    return ok({ supersededFinalOrderId: null })
  })
}

export type WithdrawCitationError =
  | 'forbidden'
  | 'not_found'
  | 'reason_required'
  | 'final_order'
  | 'not_open'

export async function withdrawCitation(
  db: Db,
  actor: Actor,
  input: { citationId: string; reason: string },
  signal: AbortSignal,
): Promise<Result<void, WithdrawCitationError>> {
  signal.throwIfAborted()
  if (!(await requireCapability(db, actor.userId, 'enforcement.manage', signal)).ok) {
    return err('forbidden')
  }
  const reason = input.reason.trim()
  if (reason === '') return err('reason_required')
  return await transactionResult(db, async (tx: Tx) => {
    const citation = await lockCitation(tx, input.citationId)
    if (citation === null) return err('not_found')
    if (citation.status === 'final_order') return err('final_order')
    if (citation.status !== 'issued' && citation.status !== 'hearing_requested') {
      return err('not_open')
    }
    await tx
      .update(citations)
      .set({ status: 'withdrawn', withdrawnReason: reason, rowVersion: citation.rowVersion + 1 })
      .where(eq(citations.id, citation.id))
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.citation_withdrawn',
        entityType: 'citation',
        entityId: citation.id,
        after: { reason },
      },
      signal,
    )
    return ok(undefined)
  })
}
