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
import { reopenCaseForResponse } from '@/features/citations/caseReopen'
import { lockCaseOfCitation, moveCitation, responseDueOf } from '@/features/citations/citationCase'
import { recordCitationFine } from '@/features/citations/citationFines'
import { citationStageOf, isOpenStage } from '@/features/citations/citationStage'
import { liveFinalOrderOf } from '@/features/citations/finalOrders'
import { payableFineCents } from '@/features/citations/issueChecks'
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

async function lockedDefaultFines(tx: Tx, citationId: string): Promise<string[] | null> {
  const fines = await tx
    .select({ id: enforcementFines.id })
    .from(enforcementFines)
    .where(eq(enforcementFines.citationId, citationId))
    .orderBy(asc(enforcementFines.id))
    .for('update')
  const fineIds = fines.map((f) => f.id)
  if (fineIds.length === 0) return fineIds
  const [paid] = await tx
    .select({ id: ledgerAllocations.id })
    .from(ledgerAllocations)
    .where(inArray(ledgerAllocations.fineId, fineIds))
    .limit(1)
  return paid === undefined ? fineIds : null
}

async function supersedeDefaultOrder(
  tx: Tx,
  actor: Actor,
  input: { order: FinalOrderRow; fineIds: string[]; receivedOn: CivilDate; now: Date },
  signal: AbortSignal,
): Promise<void> {
  const { fineIds } = input
  if (fineIds.length > 0) {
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
    .set({ responseKind: input.kind, responseReceivedOn: input.receivedOn })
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
    const stage = await citationStageOf(tx, citation)
    const order = stage === 'final_order' ? await liveFinalOrderOf(tx, citation.id) : null
    const defaultOrder = order?.kind === 'default_no_response' ? order : null
    if (stage !== 'awaiting_response' && defaultOrder === null) return err('not_open')
    if (input.receivedOn < citation.issuedOn) return err('before_issue')
    if (input.receivedOn > (await townToday(tx, now, signal))) return err('future_date')
    if (input.receivedOn > (await responseDueOf(tx, citation)).due) return err('late')
    const fineIds = defaultOrder === null ? [] : await lockedDefaultFines(tx, citation.id)
    if (fineIds === null) return err('default_fine_paid')
    if (defaultOrder !== null) {
      await reopenCaseForResponse(
        tx,
        actor,
        { kase, receivedOn: input.receivedOn },
        { signal, now },
      )
    }
    const move = { citationId: citation.id, purpose: 'respond' as const, outcome: input.kind }
    await moveCitation(tx, actor, { ...move, effectiveOn: input.receivedOn }, { signal, now })
    if (defaultOrder !== null) {
      const superseding = { order: defaultOrder, fineIds, receivedOn: input.receivedOn, now }
      await supersedeDefaultOrder(tx, actor, superseding, signal)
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
    const stage = await citationStageOf(tx, citation)
    if (stage === 'final_order') return err('final_order')
    if (!isOpenStage(stage)) return err('not_open')
    if (
      stage === 'awaiting_response' &&
      (await responseDueOf(tx, citation)).due < (await townToday(tx, now, signal))
    ) {
      return err('final_order')
    }
    const today = await townToday(tx, now, signal)
    await moveCitation(
      tx,
      actor,
      { citationId: citation.id, purpose: 'withdraw', effectiveOn: today },
      { signal, now },
    )
    await tx.update(citations).set({ withdrawnReason: reason }).where(eq(citations.id, citation.id))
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
