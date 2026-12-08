import { and, eq, isNull } from 'drizzle-orm'
import type { Db, DbOrTx, Tx } from '@/db/client'
import { type CitationRow, citationFinalOrders, citations, type FinalOrderRow } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { withResponseDue } from '@/features/citations/citationCase'
import { recordCitationFine } from '@/features/citations/citationFines'
import { citationBoardName, finalOrderDocumentInput } from '@/features/citations/citationPdf'
import { citationRuleAt } from '@/features/citations/citationRule'
import { deliveryProblem, type NoticeDelivery } from '@/features/citations/noticeDelivery'
import { attachDocument } from '@/features/documents/attach'
import { storeGeneratedBytes } from '@/features/files/ingest'
import { citationRespondentOn } from '@/features/parties/currentParty'
import { documentFrame } from '@/features/pdf/documentFrame'
import type { ObjectStore } from '@/features/storage/objectStore'
import { publishedTemplate } from '@/features/templates/findTemplate'
import { type DocumentInput, renderDocumentOrDefault } from '@/features/templates/templateBlocks'
import { completeTemplate } from '@/features/templates/templateChecks'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export async function liveFinalOrderOf(
  db: DbOrTx,
  citationId: string,
): Promise<FinalOrderRow | null> {
  const [row] = await db
    .select()
    .from(citationFinalOrders)
    .where(
      and(eq(citationFinalOrders.citationId, citationId), isNull(citationFinalOrders.supersededAt)),
    )
  return row ?? null
}

interface FinalOrderOf {
  citation: CitationRow
  order: FinalOrderRow
}

export async function finalOrderDocumentFor(
  db: DbOrTx,
  input: FinalOrderOf,
  signal: AbortSignal,
  store?: ObjectStore,
): Promise<DocumentInput> {
  return finalOrderDocumentInput({
    ...input,
    citation: await withResponseDue(db, input.citation),
    rule: citationRuleAt(input.citation.ruleKey, input.citation.ruleVersion),
    boardName: await citationBoardName(db, signal),
    frame: await documentFrame(db, {}, signal, store),
    ...(await citationRespondentOn(
      db,
      input.citation.id,
      input.order.enteredOn as CivilDate,
      signal,
    )),
  })
}

export async function storeFinalOrderDocument(
  tx: Tx,
  store: ObjectStore,
  actor: Actor,
  input: FinalOrderOf,
  signal: AbortSignal,
): Promise<string> {
  const template = completeTemplate(await publishedTemplate(tx, 'citation_final_order', signal))
  const bytes = await renderDocumentOrDefault(
    'citation_final_order',
    template,
    await finalOrderDocumentFor(tx, input, signal, store),
  )
  const stored = await storeGeneratedBytes(tx, store, bytes, 'application/pdf', signal)
  const attached = await attachDocument(
    tx,
    actor,
    {
      target: { kind: 'enforcement_case', id: input.citation.caseId },
      title: `Final order on citation ${input.citation.number}`,
      docKind: 'enforcement_letter',
      file: {
        sha256: stored.sha256,
        filename: `${input.citation.number}-final-order.pdf`,
        contentType: 'application/pdf',
      },
    },
    signal,
  )
  await tx
    .update(citationFinalOrders)
    .set({ documentId: attached.documentId })
    .where(eq(citationFinalOrders.id, input.order.id))
  return attached.documentId
}

export type FinalOrderNoticeError =
  | 'forbidden'
  | 'not_found'
  | 'superseded'
  | 'already_noticed'
  | 'before_entry'
  | 'future_date'
  | 'resident_not_confirmed'

export async function lockFinalOrder(
  tx: Tx,
  finalOrderId: string,
): Promise<{ order: FinalOrderRow; citation: CitationRow } | null> {
  const [order] = await tx
    .select()
    .from(citationFinalOrders)
    .where(eq(citationFinalOrders.id, finalOrderId))
    .for('update')
  if (order === undefined) return null
  const [citation] = await tx.select().from(citations).where(eq(citations.id, order.citationId))
  return citation === undefined ? null : { order, citation }
}

export async function recordFinalOrderNotice(
  db: Db,
  store: ObjectStore,
  actor: Actor,
  input: { finalOrderId: string; sentOn: CivilDate } & NoticeDelivery,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, FinalOrderNoticeError>> {
  signal.throwIfAborted()
  if (!(await requireCapability(db, actor.userId, 'enforcement.manage', signal)).ok) {
    return err('forbidden')
  }
  return await transactionResult(db, async (tx: Tx) => {
    const found = await lockFinalOrder(tx, input.finalOrderId)
    if (found === null) return err('not_found')
    const { order, citation } = found
    if (order.supersededAt !== null) return err('superseded')
    if (order.noticeSentOn !== null) return err('already_noticed')
    if (input.sentOn < order.enteredOn) return err('before_entry')
    if (input.sentOn > (await townToday(tx, now, signal))) return err('future_date')
    const delivery = deliveryProblem(input)
    if (delivery !== null) return err(delivery)
    if (order.documentId === null) {
      await storeFinalOrderDocument(tx, store, actor, { citation, order }, signal)
    }
    await tx
      .update(citationFinalOrders)
      .set({ noticeSentOn: input.sentOn, noticeMethod: input.method })
      .where(eq(citationFinalOrders.id, order.id))
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.citation_final_order_noticed',
        entityType: 'citation_final_order',
        entityId: order.id,
        after: { sentOn: input.sentOn, method: input.method },
      },
      signal,
    )
    return ok(undefined)
  })
}

export type RemedyResultError =
  | 'forbidden'
  | 'not_found'
  | 'no_remedy'
  | 'already_recorded'
  | 'before_due'
  | 'future_date'

export async function recordRemedyResult(
  db: Db,
  actor: Actor,
  input: { finalOrderId: string; remedied: boolean; on: CivilDate },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, RemedyResultError>> {
  signal.throwIfAborted()
  if (!(await requireCapability(db, actor.userId, 'enforcement.manage', signal)).ok) {
    return err('forbidden')
  }
  return await transactionResult(db, async (tx: Tx) => {
    const found = await lockFinalOrder(tx, input.finalOrderId)
    if (found === null || found.order.supersededAt !== null) return err('not_found')
    const { order, citation } = found
    if (order.remedyDueOn === null) return err('no_remedy')
    if (order.remedyResult !== null) return err('already_recorded')
    if (!input.remedied && input.on <= order.remedyDueOn) return err('before_due')
    if (input.on > (await townToday(tx, now, signal))) return err('future_date')
    await tx
      .update(citationFinalOrders)
      .set({ remedyResult: input.remedied ? 'remedied' : 'not_remedied', remedyResultOn: input.on })
      .where(eq(citationFinalOrders.id, order.id))
    if (!input.remedied && order.fineIfNotRemediedCents !== null) {
      await recordCitationFine(
        tx,
        actor,
        { citation, amountCents: order.fineIfNotRemediedCents, imposedOn: input.on },
        signal,
      )
    }
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.citation_remedy_result',
        entityType: 'citation_final_order',
        entityId: order.id,
        after: { remedied: input.remedied, on: input.on },
      },
      signal,
    )
    return ok(undefined)
  })
}

export type CitationAppealError =
  | 'forbidden'
  | 'not_found'
  | 'appeal_waived'
  | 'already_recorded'
  | 'before_order'
  | 'future_date'

export async function recordCitationAppeal(
  db: Db,
  actor: Actor,
  input: { finalOrderId: string; filedOn: CivilDate },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ untimely: boolean }, CitationAppealError>> {
  signal.throwIfAborted()
  if (!(await requireCapability(db, actor.userId, 'enforcement.manage', signal)).ok) {
    return err('forbidden')
  }
  return await transactionResult(db, async (tx: Tx) => {
    const found = await lockFinalOrder(tx, input.finalOrderId)
    if (found === null || found.order.supersededAt !== null) return err('not_found')
    const { order } = found
    if (order.appealWaived || order.appealDue === null) return err('appeal_waived')
    if (order.appealFiledOn !== null) return err('already_recorded')
    if (input.filedOn < order.enteredOn) return err('before_order')
    if (input.filedOn > (await townToday(tx, now, signal))) return err('future_date')
    await tx
      .update(citationFinalOrders)
      .set({ appealFiledOn: input.filedOn })
      .where(eq(citationFinalOrders.id, order.id))
    const untimely = input.filedOn > order.appealDue.due
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.citation_appeal_filed',
        entityType: 'citation_final_order',
        entityId: order.id,
        after: { filedOn: input.filedOn, untimely },
      },
      signal,
    )
    return ok({ untimely })
  })
}
