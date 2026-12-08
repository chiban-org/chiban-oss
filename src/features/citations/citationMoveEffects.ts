import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { citationFinalOrders, citations } from '@/db/schema'
import { toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { recordCitationFine } from '@/features/citations/citationFines'
import { payableFineCents } from '@/features/citations/issueChecks'
import type { RecordedMove } from '@/features/lifecycle/kinds/registry'

async function enterDefaultOrder(tx: Tx, move: RecordedMove, signal: AbortSignal) {
  const [citation] = await tx.select().from(citations).where(eq(citations.id, move.case.id))
  if (citation === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'A citation moved by law is missing', {
      citationId: move.case.id,
    })
  }
  const [order] = await tx
    .insert(citationFinalOrders)
    .values({
      caseTransitionId: move.transitionId,
      citationId: citation.id,
      kind: 'default_no_response',
      enteredOn: move.effectiveOn,
      appealWaived: true,
      appealDue: null,
      enteredBy: null,
    })
    .returning({ id: citationFinalOrders.id })
  await recordCitationFine(
    tx,
    null,
    { citation, amountCents: payableFineCents(citation), imposedOn: move.effectiveOn },
    signal,
  )
  await writeAudit(
    tx,
    {
      actor: toAuditActor(move.recordedBy),
      action: 'enforcement.citation_final_order',
      entityType: 'citation',
      entityId: citation.id,
      after: {
        finalOrderId: order?.id ?? null,
        kind: 'default_no_response',
        enteredOn: move.effectiveOn,
      },
    },
    signal,
  )
}

export async function afterCitationMove(
  tx: Tx,
  move: RecordedMove,
  signal: AbortSignal,
): Promise<void> {
  if (move.byLaw) await enterDefaultOrder(tx, move, signal)
}
