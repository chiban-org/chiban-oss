import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, Tx } from '@/db/client'
import {
  COUNSEL_OUTCOME_KINDS,
  COUNSEL_PURPOSES,
  counselOutcomes,
  counselReferrals,
  cureNotices,
  documents,
  enforcementCases,
  enforcementOrders,
  violationFindings,
  violationNotices,
} from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { attachDocument } from '@/features/documents/attach'
import { nowAfterLastMove, offersPurpose } from '@/features/enforcement/caseLifecycle'
import { buildCounselPacket } from '@/features/enforcement/counselPacket'
import { COURT_OUTCOMES, type CounselOutcomeKind } from '@/features/enforcement/courtOutcomes'
import { orderAvailableForFindings } from '@/features/enforcement/orderAvailability'
import { NOT_LIVE_ORDER } from '@/features/enforcement/workPlanInput'
import { storeGeneratedBytes } from '@/features/files/ingest'
import { moveCase } from '@/features/lifecycle/kinds/moveCase'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { civilDateSchema } from '@/features/packs/schema'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'
import type { ObjectStore } from '@/features/storage/objectStore'
import { err, ok, type Result } from '@/types/result'

const ReferSchema = z.object({
  caseId: z.string().uuid(),
  counselName: z.string().trim().min(1).max(200),
  purpose: z.enum(COUNSEL_PURPOSES),
  referredOn: civilDateSchema,
})

async function counselNoticeSent(tx: Tx, caseId: string): Promise<boolean> {
  const findings = await tx
    .select({ status: violationFindings.status, provisionKind: violationFindings.provisionKind })
    .from(violationFindings)
    .where(eq(violationFindings.caseId, caseId))
  if (orderAvailableForFindings(findings)) return true
  const [[violation], [cure]] = await Promise.all([
    tx
      .select({ id: violationNotices.id })
      .from(violationNotices)
      .where(eq(violationNotices.caseId, caseId))
      .limit(1),
    tx
      .select({ id: cureNotices.id })
      .from(cureNotices)
      .where(eq(cureNotices.caseId, caseId))
      .limit(1),
  ])
  return violation !== undefined || cure !== undefined
}

export async function referToCounsel(
  db: Db,
  store: ObjectStore,
  actor: Actor,
  input: z.input<typeof ReferSchema>,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<
  Result<
    { referralId: string; packetDocumentId: string },
    'forbidden' | 'invalid' | 'not_found' | 'case_closed' | 'counsel_notice_required'
  >
> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.refer_counsel', signal)
  if (!allowed.ok) return err('forbidden')
  const parsed = ReferSchema.safeParse(input)
  if (!parsed.success) return err('invalid')
  const value = parsed.data
  return await transactionResult(db, async (tx) => {
    await lockClosuresShared(tx)
    const [caseRow] = await tx
      .select({ number: enforcementCases.number, stateCategory: enforcementCases.stateCategory })
      .from(enforcementCases)
      .where(eq(enforcementCases.id, value.caseId))
      .for('update')
    if (caseRow === undefined) return err('not_found')
    if ((TERMINAL_CATEGORIES as readonly string[]).includes(caseRow.stateCategory)) {
      return err('case_closed')
    }
    if (!(await counselNoticeSent(tx, value.caseId))) return err('counsel_notice_required')
    const bytes = await buildCounselPacket(tx, value.caseId, value.referredOn, now, signal)
    const stored = await storeGeneratedBytes(tx, store, bytes, 'application/pdf', signal)
    const attached = await attachDocument(
      tx,
      actor,
      {
        target: { kind: 'enforcement_case', id: value.caseId },
        title: `Counsel packet for ${caseRow.number}`,
        docKind: 'enforcement_letter',
        file: {
          sha256: stored.sha256,
          filename: `${caseRow.number}-counsel-packet.pdf`,
          contentType: 'application/pdf',
        },
      },
      signal,
    )
    const [row] = await tx
      .insert(counselReferrals)
      .values({
        caseId: value.caseId,
        referredOn: value.referredOn,
        counselName: value.counselName,
        purpose: value.purpose,
        packetDocumentId: attached.documentId,
        referredBy: actor.userId,
      })
      .returning({ id: counselReferrals.id })
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.counsel_referred',
        entityType: 'enforcement_case',
        entityId: value.caseId,
        after: { referralId: row?.id, purpose: value.purpose },
      },
      signal,
    )
    return ok({ referralId: row?.id ?? '', packetDocumentId: attached.documentId })
  })
}

interface CourtCandidate {
  state: string
  lifecycleKey: string | null
  lifecycleVersion: number | null
}

async function statusOf(tx: Tx, caseId: string): Promise<string> {
  const [row] = await tx
    .select({ status: enforcementCases.status })
    .from(enforcementCases)
    .where(eq(enforcementCases.id, caseId))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'The moved case is gone')
  return row.status
}

async function movesIntoCourt(
  tx: Tx,
  caseId: string,
  row: CourtCandidate,
  kind: CounselOutcomeKind,
): Promise<boolean> {
  if (!offersPurpose(row, 'enter_court') || !COURT_OUTCOMES.includes(kind)) return false
  const [findings, orders] = await Promise.all([
    tx
      .select({ status: violationFindings.status, provisionKind: violationFindings.provisionKind })
      .from(violationFindings)
      .where(eq(violationFindings.caseId, caseId)),
    tx
      .select({ status: enforcementOrders.status })
      .from(enforcementOrders)
      .where(eq(enforcementOrders.caseId, caseId)),
  ])
  if (orders.some((o) => !NOT_LIVE_ORDER.includes(o.status))) return false
  return !orderAvailableForFindings(findings)
}

const OutcomeSchema = z.object({
  referralId: z.string().uuid(),
  kind: z.enum(COUNSEL_OUTCOME_KINDS),
  occurredOn: civilDateSchema,
  court: z.string().trim().min(1).max(200).optional(),
  docket: z.string().trim().min(1).max(100).optional(),
  documentId: z.string().uuid().optional(),
  note: z.string().trim().min(1).max(2000).optional(),
})

export async function recordCounselOutcome(
  db: Db,
  actor: Actor,
  input: z.input<typeof OutcomeSchema>,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<
  Result<
    { outcomeId: string },
    'forbidden' | 'invalid' | 'not_found' | 'document_invalid' | 'case_closed'
  >
> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.refer_counsel', signal)
  if (!allowed.ok) return err('forbidden')
  const parsed = OutcomeSchema.safeParse(input)
  if (!parsed.success) return err('invalid')
  const value = parsed.data
  return await transactionResult(db, async (tx) => {
    const [referral] = await tx
      .select()
      .from(counselReferrals)
      .where(eq(counselReferrals.id, value.referralId))
    if (referral === undefined) return err('not_found')
    await lockClosuresShared(tx)
    const [caseRow] = await tx
      .select({
        state: enforcementCases.state,
        stateCategory: enforcementCases.stateCategory,
        lifecycleKey: enforcementCases.lifecycleKey,
        lifecycleVersion: enforcementCases.lifecycleVersion,
      })
      .from(enforcementCases)
      .where(eq(enforcementCases.id, referral.caseId))
      .for('update')
    if ((TERMINAL_CATEGORIES as readonly string[]).includes(caseRow?.stateCategory ?? '')) {
      return err('case_closed')
    }
    if (value.documentId !== undefined) {
      const [doc] = await tx
        .select({ id: documents.id })
        .from(documents)
        .where(
          and(
            eq(documents.id, value.documentId),
            eq(documents.recordKind, 'enforcement_case'),
            eq(documents.recordId, referral.caseId),
          ),
        )
      if (doc === undefined) return err('document_invalid')
    }
    const [row] = await tx
      .insert(counselOutcomes)
      .values({
        referralId: value.referralId,
        kind: value.kind,
        occurredOn: value.occurredOn,
        court: value.court ?? null,
        docket: value.docket ?? null,
        documentId: value.documentId ?? null,
        note: value.note ?? null,
        recordedBy: actor.userId,
      })
      .returning({ id: counselOutcomes.id })
    const intoCourt =
      caseRow !== undefined && (await movesIntoCourt(tx, referral.caseId, caseRow, value.kind))
    if (intoCourt) {
      const moved = await moveCase(
        tx,
        actor,
        {
          case: { kind: 'enforcement_case', id: referral.caseId },
          purpose: 'enter_court',
        },
        signal,
        await nowAfterLastMove(tx, referral.caseId, now, signal),
      )
      if (!moved.ok) {
        throw new AppError(ErrorIds.DB_INVARIANT, 'The counsel outcome could not move the case', {
          error: moved.error,
        })
      }
    }
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.counsel_outcome',
        entityType: 'enforcement_case',
        entityId: referral.caseId,
        after: {
          outcomeId: row?.id,
          kind: value.kind,
          occurredOn: value.occurredOn,
          ...(intoCourt ? { status: await statusOf(tx, referral.caseId) } : {}),
        },
      },
      signal,
    )
    return ok({ outcomeId: row?.id ?? '' })
  })
}
