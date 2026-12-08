import { and, asc, eq, inArray } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import {
  type CitationRow,
  citationFinalOrders,
  citationHearings,
  citations,
  enforcementFines,
  type FinalOrderRow,
  ledgerAllocations,
} from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { responseDueOf } from '@/features/citations/citationCase'
import { recordCitationFine } from '@/features/citations/citationFines'
import { liveFinalOrderOf } from '@/features/citations/finalOrders'
import { payableFineCents } from '@/features/citations/issueChecks'
import { lockCaseOfCitation, reopenFinishedCase } from '@/features/citations/reopenCase'
import { withStatus } from '@/features/lifecycle/kinds/legacyCategories'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { townToday } from '@/features/town/today'
import { formatCivilDate } from '@/lib/formatDate'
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

async function supersedeDefaultOrder(
  tx: Tx,
  actor: Actor,
  input: { citation: CitationRow; order: FinalOrderRow; receivedOn: CivilDate; now: Date },
  signal: AbortSignal,
): Promise<boolean> {
  const fines = await tx
    .select({ id: enforcementFines.id })
    .from(enforcementFines)
    .where(eq(enforcementFines.citationId, input.citation.id))
    .orderBy(asc(enforcementFines.id))
    .for('update')
  const fineIds = fines.map((f) => f.id)
  if (fineIds.length > 0) {
    const [paid] = await tx
      .select({ id: ledgerAllocations.id })
      .from(ledgerAllocations)
      .where(inArray(ledgerAllocations.fineId, fineIds))
      .limit(1)
    if (paid !== undefined) return false
    await tx.delete(enforcementFines).where(inArray(enforcementFines.id, fineIds))
  }
  const reason = `A timely response dated ${formatCivilDate(input.receivedOn)} was entered after the default order.`
  await tx
    .update(citationFinalOrders)
    .set({ supersededAt: input.now, supersededReason: reason })
    .where(eq(citationFinalOrders.id, input.order.id))
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'enforcement.citation_default_superseded',
      entityType: 'citation_final_order',
      entityId: input.order.id,
      after: { receivedOn: input.receivedOn, removedFineIds: fineIds },
    },
    signal,
  )
  return true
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
      ...withStatus('citation', input.kind),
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
    await lockClosuresShared(tx)
    const kase = await lockCaseOfCitation(tx, input.citationId)
    const citation = await lockCitation(tx, input.citationId)
    if (citation === null || kase === null) return err('not_found')
    const order = citation.status === 'final_order' ? await liveFinalOrderOf(tx, citation.id) : null
    const defaultOrder = order?.kind === 'default_no_response' ? order : null
    if (citation.status !== 'issued' && defaultOrder === null) return err('not_open')
    if (input.receivedOn < citation.issuedOn) return err('before_issue')
    if (input.receivedOn > (await townToday(tx, now, signal))) return err('future_date')
    if (input.receivedOn > (await responseDueOf(tx, citation)).due) return err('late')
    if (defaultOrder !== null) {
      const superseded = await supersedeDefaultOrder(
        tx,
        actor,
        { citation, order: defaultOrder, receivedOn: input.receivedOn, now },
        signal,
      )
      if (!superseded) return err('default_fine_paid')
      await reopenFinishedCase(tx, actor, { kase, receivedOn: input.receivedOn }, signal)
    }
    await applyResponse(tx, actor, citation, input, signal)
    return ok({ supersededFinalOrderId: defaultOrder?.id ?? null })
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
  now: Date = new Date(),
): Promise<Result<void, WithdrawCitationError>> {
  signal.throwIfAborted()
  if (!(await requireCapability(db, actor.userId, 'enforcement.manage', signal)).ok) {
    return err('forbidden')
  }
  const reason = input.reason.trim()
  if (reason === '') return err('reason_required')
  return await transactionResult(db, async (tx: Tx) => {
    await lockClosuresShared(tx)
    const citation = await lockCitation(tx, input.citationId)
    if (citation === null) return err('not_found')
    if (citation.status === 'final_order') return err('final_order')
    if (citation.status !== 'issued' && citation.status !== 'hearing_requested') {
      return err('not_open')
    }
    if (
      citation.status === 'issued' &&
      (await responseDueOf(tx, citation)).due < (await townToday(tx, now, signal))
    ) {
      return err('final_order')
    }
    await tx
      .update(citations)
      .set({
        ...withStatus('citation', 'withdrawn'),
        withdrawnReason: reason,
        rowVersion: citation.rowVersion + 1,
      })
      .where(eq(citations.id, citation.id))
    await tx
      .update(citationHearings)
      .set({ status: 'cancelled' })
      .where(
        and(eq(citationHearings.citationId, citation.id), eq(citationHearings.status, 'scheduled')),
      )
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
