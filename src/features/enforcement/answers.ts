import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Db, DbOrTx, Tx } from '@/db/client'
import { documents, enforcementOrders, orderServiceRecipients } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import type { SubjectDue } from '@/features/clocks/subjectDue'
import { mustMoveOrder, orderOffers } from '@/features/enforcement/orderLifecycle'
import { enforcementRulesFor } from '@/features/enforcement/ruleLinks'
import { loadServiceState, orderRule, statusOf } from '@/features/enforcement/service'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import {
  instanceDuesFor,
  liveInstanceClock,
  meetInstanceClock,
  restartInstanceClock,
} from '@/features/lifecycle/vocabulary/clockStarts/instanceClocks'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { civilDateSchema } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export function orderRef(orderId: string): CaseRef {
  return { kind: 'enforcement_order', id: orderId }
}

export async function refreshAnswerDues(
  tx: Tx,
  orderId: string,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted()
  const [order] = await tx.select().from(enforcementOrders).where(eq(enforcementOrders.id, orderId))
  if (order === undefined) return
  const rule = orderRule(order)
  const answerRule = enforcementRulesFor(rule).answer
  const state = await loadServiceState(tx, orderId, signal)
  const status = statusOf(rule, state)
  const owner = orderRef(orderId)
  for (const recipient of state.recipients) {
    const served = status.servedOn[recipient.id]
    if (served === undefined) continue
    const live = await liveInstanceClock(tx, owner, answerRule.key, recipient.id)
    if (live !== undefined && (recipient.row.answeredOn !== null || live.startDate === served)) {
      continue
    }
    const start = { owner, rule: answerRule, onDate: served, instanceKey: recipient.id }
    await restartInstanceClock(tx, start, signal)
    const answeredOn = recipient.row.answeredOn as CivilDate | null
    if (answeredOn === null) continue
    const key = { owner, ruleKey: answerRule.key, instanceKey: recipient.id }
    await meetInstanceClock(tx, key, answeredOn, signal)
  }
}

export async function answerDuesOf(
  db: DbOrTx,
  orderId: string,
): Promise<ReadonlyMap<string, SubjectDue>> {
  return await instanceDuesFor(db, 'enforcement_order', [orderId])
}

const AnswerSchema = z.object({
  recipientId: z.string().uuid(),
  answeredOn: civilDateSchema,
  documentId: z.string().uuid(),
})

export async function recordAnswer(
  db: Db,
  actor: Actor,
  input: z.input<typeof AnswerSchema>,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, 'forbidden' | 'invalid' | 'not_found' | 'document_invalid'>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.record_service', signal)
  if (!allowed.ok) return err('forbidden')
  const parsed = AnswerSchema.safeParse(input)
  if (!parsed.success) return err('invalid')
  const value = parsed.data
  return await transactionResult(db, async (tx) => {
    await lockClosuresShared(tx)
    const [recipient] = await tx
      .select()
      .from(orderServiceRecipients)
      .where(eq(orderServiceRecipients.id, value.recipientId))
    if (recipient === undefined) return err('not_found')
    const [order] = await tx
      .select()
      .from(enforcementOrders)
      .where(eq(enforcementOrders.id, recipient.orderId))
      .for('update')
    if (order === undefined) return err('not_found')
    const [doc] = await tx
      .select({ id: documents.id })
      .from(documents)
      .where(
        and(
          eq(documents.id, value.documentId),
          eq(documents.recordKind, 'enforcement_case'),
          eq(documents.recordId, order.caseId),
        ),
      )
    if (doc === undefined) return err('document_invalid')
    await tx
      .update(orderServiceRecipients)
      .set({ answeredOn: value.answeredOn, answerDocumentId: value.documentId })
      .where(eq(orderServiceRecipients.id, value.recipientId))
    const answerKey = enforcementRulesFor(orderRule(order)).answer.key
    const key = { owner: orderRef(order.id), ruleKey: answerKey, instanceKey: value.recipientId }
    await meetInstanceClock(tx, key, value.answeredOn, signal)
    if (await orderOffers(tx, order.id, 'answer')) {
      const run = { actor, signal, now }
      await mustMoveOrder(tx, order.id, { purpose: 'answer', on: value.answeredOn }, run)
    }
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.answer_recorded',
        entityType: 'enforcement_order',
        entityId: order.id,
        after: { recipientId: value.recipientId, answeredOn: value.answeredOn },
      },
      signal,
    )
    return ok(undefined)
  })
}
