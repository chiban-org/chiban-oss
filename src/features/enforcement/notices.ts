import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, Tx } from '@/db/client'
import { enforcementCases, NOTICE_METHODS, violationFindings, violationNotices } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { townAppealRightsFromRoutes } from '@/features/decisions/appealRights'
import { attachDocument } from '@/features/documents/attach'
import { offersPurpose } from '@/features/enforcement/caseLifecycle'
import { casePenaltyOf } from '@/features/enforcement/casePenalty'
import { isTerminalCategory } from '@/features/enforcement/caseStates'
import {
  lastMoveOn,
  laterOf,
  nowCovering,
  type OrderRun,
} from '@/features/enforcement/orderLifecycle'
import { renderNoticePdf } from '@/features/enforcement/orderPdf'
import { storeGeneratedBytes } from '@/features/files/ingest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { moveCase } from '@/features/lifecycle/kinds/moveCase'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import { civilDateSchema } from '@/features/packs/schema'
import { documentFrame } from '@/features/pdf/documentFrame'
import type { ObjectStore } from '@/features/storage/objectStore'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

const SendSchema = z
  .object({
    caseId: z.string().uuid(),
    findingIds: z.array(z.string().uuid()).min(1),
    sentOn: civilDateSchema,
    method: z.enum(NOTICE_METHODS),
    recipientName: z.string().trim().min(1).max(200).nullish(),
    recipientAddress: z.string().trim().min(1).max(500).nullish(),
    correctBy: civilDateSchema.nullish(),
  })
  .refine((v) => v.correctBy == null || v.correctBy >= v.sentOn)

const ADMINISTRATIVE_DECISION = {
  kind: 'administrative_decision',
  outcome: null,
  significant: null,
} as const

function declaresNotice(row: { lifecycleKey: string | null; lifecycleVersion: number | null }) {
  if (row.lifecycleKey === null || row.lifecycleVersion === null) return false
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  return lifecycle.transitions.some((t) => t.purpose === 'send_notice')
}

function noticeRefused(row: typeof enforcementCases.$inferSelect): boolean {
  if (!declaresNotice(row)) return isTerminalCategory(row.stateCategory)
  return !offersPurpose(row, 'send_notice')
}

async function recordNoticeMove(
  tx: Tx,
  row: typeof enforcementCases.$inferSelect,
  notice: { sentOn: CivilDate; documentId: string },
  run: OrderRun,
): Promise<void> {
  if (!declaresNotice(row)) return
  const ref: CaseRef = { kind: 'enforcement_case', id: row.id }
  const on = laterOf(notice.sentOn, await lastMoveOn(tx, ref))
  const moved = await moveCase(
    tx,
    run.actor,
    {
      case: ref,
      purpose: 'send_notice',
      effectiveOn: on,
      payload: { document_id: notice.documentId },
    },
    run.signal,
    nowCovering(run.now, on),
  )
  if (!moved.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'The notice move was refused', { error: moved.error })
  }
}

export async function sendViolationNotice(
  db: Db,
  store: ObjectStore,
  actor: Actor,
  input: z.input<typeof SendSchema>,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<
  Result<
    { noticeId: string; documentId: string },
    'forbidden' | 'invalid' | 'not_found' | 'findings_invalid' | 'case_closed'
  >
> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
  if (!allowed.ok) return err('forbidden')
  const parsed = SendSchema.safeParse(input)
  if (!parsed.success) return err('invalid')
  const value = parsed.data
  return await transactionResult(db, async (tx) => {
    await lockClosuresShared(tx)
    const [caseRow] = await tx
      .select()
      .from(enforcementCases)
      .where(eq(enforcementCases.id, value.caseId))
      .for('update')
    if (caseRow === undefined) return err('not_found')
    if (noticeRefused(caseRow)) return err('case_closed')
    const findings = await tx
      .select()
      .from(violationFindings)
      .where(
        and(
          inArray(violationFindings.id, value.findingIds),
          eq(violationFindings.caseId, value.caseId),
          eq(violationFindings.status, 'open'),
        ),
      )
    if (findings.length !== new Set(value.findingIds).size) return err('findings_invalid')
    const recipientName = value.recipientName ?? null
    const recipientAddress = value.recipientAddress ?? null
    const correctBy = value.correctBy ?? null
    const bytes = await renderNoticePdf({
      frame: await documentFrame(tx, {}, signal, store),
      caseNumber: caseRow.number,
      locationText: caseRow.locationText,
      findings,
      sentOn: value.sentOn,
      recipientName,
      recipientAddress,
      correctBy,
      authority: casePenaltyOf(null, caseRow.cureRuleKey)?.rule.citation.label ?? null,
      appealRights: await townAppealRightsFromRoutes(tx, ADMINISTRATIVE_DECISION, signal),
    })
    const stored = await storeGeneratedBytes(tx, store, bytes, 'application/pdf', signal)
    const attached = await attachDocument(
      tx,
      actor,
      {
        target: { kind: 'enforcement_case', id: value.caseId },
        title: `Notice of violation for ${caseRow.number}`,
        docKind: 'enforcement_letter',
        file: {
          sha256: stored.sha256,
          filename: `${caseRow.number}-notice-of-violation.pdf`,
          contentType: 'application/pdf',
        },
      },
      signal,
    )
    const [notice] = await tx
      .insert(violationNotices)
      .values({
        caseId: value.caseId,
        findingIds: value.findingIds,
        sentOn: value.sentOn,
        method: value.method,
        sentBy: actor.userId,
        documentId: attached.documentId,
        recipientName,
        recipientAddress,
        correctBy,
      })
      .returning({ id: violationNotices.id })
    await recordNoticeMove(
      tx,
      caseRow,
      { sentOn: value.sentOn, documentId: attached.documentId },
      {
        actor,
        signal,
        now,
      },
    )
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.notice_sent',
        entityType: 'violation_notice',
        entityId: notice?.id ?? '',
        after: { caseId: value.caseId, method: value.method, sentOn: value.sentOn },
      },
      signal,
    )
    return ok({ noticeId: notice?.id ?? '', documentId: attached.documentId })
  })
}

const ReceiptSchema = z.object({
  noticeId: z.string().uuid(),
  receivedOn: civilDateSchema,
  basis: z.string().trim().min(1).max(500),
})

export async function recordNoticeReceipt(
  db: Db,
  actor: Actor,
  input: z.input<typeof ReceiptSchema>,
  signal: AbortSignal,
): Promise<Result<void, 'forbidden' | 'invalid' | 'not_found'>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
  if (!allowed.ok) return err('forbidden')
  const parsed = ReceiptSchema.safeParse(input)
  if (!parsed.success) return err('invalid')
  const value = parsed.data
  return await transactionResult(db, async (tx) => {
    const [before] = await tx
      .select()
      .from(violationNotices)
      .where(eq(violationNotices.id, value.noticeId))
      .for('update')
    if (before === undefined) return err('not_found')
    await tx
      .update(violationNotices)
      .set({ receivedOn: value.receivedOn, receiptBasis: value.basis })
      .where(eq(violationNotices.id, value.noticeId))
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.notice_received',
        entityType: 'violation_notice',
        entityId: value.noticeId,
        before: { receivedOn: before.receivedOn },
        after: { receivedOn: value.receivedOn, basis: value.basis },
      },
      signal,
    )
    return ok(undefined)
  })
}
