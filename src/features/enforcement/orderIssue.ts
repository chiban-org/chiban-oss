import { eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, Tx } from '@/db/client'
import {
  type EnforcementStatus,
  enforcementCases,
  enforcementOrders,
  users,
  violationFindings,
} from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { attachDocument } from '@/features/documents/attach'
import { lockCase } from '@/features/enforcement/cases'
import { designationOn } from '@/features/enforcement/designations'
import { contentProblem, issueBlock } from '@/features/enforcement/orderIssueChecks'
import { moveOrder, type OrderRun, openOrder } from '@/features/enforcement/orderLifecycle'
import { renderOrderPdf } from '@/features/enforcement/orderPdf'
import { provisionKindOpenFor } from '@/features/enforcement/provisionKindCutoff'
import { stayFor } from '@/features/enforcement/stay'
import { storeGeneratedBytes } from '@/features/files/ingest'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { packRoles } from '@/features/packs/roles'
import {
  type CeaseAndDesistRule,
  civilDateSchema,
  type OrderContentField,
} from '@/features/packs/schema'
import { documentFrame } from '@/features/pdf/documentFrame'
import type { ObjectStore } from '@/features/storage/objectStore'
import { publishedTemplate } from '@/features/templates/findTemplate'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

const ORDERABLE_STATUSES: readonly EnforcementStatus[] = ['violation_found', 'order_issued']
const PAST_ORDER_STATUSES: readonly EnforcementStatus[] = ['in_court', 'resolved', 'closed']

export function issuerAuthorized(rule: CeaseAndDesistRule, designated: boolean): boolean {
  return designated || !rule.issuerMustBeDesignated
}

export type IssueOrderError =
  | 'forbidden'
  | 'invalid'
  | 'not_found'
  | 'not_a_draft'
  | 'stale_version'
  | 'case_not_ready'
  | 'case_past_orders'
  | 'stayed'
  | 'not_designated'
  | 'deadline_before_issue'
  | 'notice_required'
  | 'building_code_not_enforced'
  | { missingContent: OrderContentField[] }
  | { findingsNotOpen: string[] }

const IssueSchema = z.object({
  orderId: z.string().uuid(),
  issuedOn: civilDateSchema,
  expectedRowVersion: z.number().int(),
})

async function lockedDraft(
  tx: Tx,
  value: { orderId: string; expectedRowVersion: number },
): Promise<Result<typeof enforcementOrders.$inferSelect, IssueOrderError>> {
  await lockClosuresShared(tx)
  const [seen] = await tx
    .select({ caseId: enforcementOrders.caseId })
    .from(enforcementOrders)
    .where(eq(enforcementOrders.id, value.orderId))
  if (seen === undefined) return err('not_found')
  await lockCase(tx, seen.caseId)
  const [order] = await tx
    .select()
    .from(enforcementOrders)
    .where(eq(enforcementOrders.id, value.orderId))
    .for('update')
  if (order === undefined) return err('not_found')
  if (order.state !== PRE_FILING_STATE) return err('not_a_draft')
  if (order.rowVersion !== value.expectedRowVersion) return err('stale_version')
  return ok(order)
}

async function issueMove(
  tx: Tx,
  orderId: string,
  issuedOn: CivilDate,
  run: OrderRun,
): Promise<Result<void, 'stayed'>> {
  const moved = await moveOrder(tx, orderId, { purpose: 'issue_order', on: issuedOn }, run)
  if (moved.ok) return ok(undefined)
  if (moved.error === 'blocked_by_hold') return err('stayed')
  throw new AppError(ErrorIds.DB_INVARIANT, 'The order could not be issued', {
    error: moved.error,
  })
}

export async function issueOrder(
  db: Db,
  store: ObjectStore,
  actor: Actor,
  input: z.input<typeof IssueSchema>,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ documentId: string }, IssueOrderError>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.issue_order', signal)
  if (!allowed.ok) return err('forbidden')
  const parsed = IssueSchema.safeParse(input)
  if (!parsed.success) return err('invalid')
  const value = parsed.data
  return await transactionResult<{ documentId: string }, IssueOrderError>(db, async (tx) => {
    const locked = await lockedDraft(tx, value)
    if (!locked.ok) return locked
    const order = locked.value
    const [caseRow] = await tx
      .select()
      .from(enforcementCases)
      .where(eq(enforcementCases.id, order.caseId))
    if (caseRow === undefined) return err('not_found')
    if ((await stayFor(tx, caseRow.id, value.issuedOn, signal)).stayed) return err('stayed')
    if (PAST_ORDER_STATUSES.includes(caseRow.status)) return err('case_past_orders')
    if (!ORDERABLE_STATUSES.includes(caseRow.status)) return err('case_not_ready')
    const rule = ruleByKey(loadPack(), order.ruleKey, order.ruleVersion)
    if (rule.kind !== 'cease_and_desist') {
      throw new AppError(ErrorIds.ENF_INVARIANT, 'Order rule is not a cease and desist rule', {
        key: order.ruleKey,
      })
    }
    if (
      order.ruleKey === packRoles().rules.buildingCodeOrder &&
      !(await provisionKindOpenFor(tx, 'building_code', caseRow.createdAt, signal))
    ) {
      return err('building_code_not_enforced')
    }
    const designation = await designationOn(tx, actor.userId, value.issuedOn)
    if (!issuerAuthorized(rule, designation !== null)) return err('not_designated')
    const findings = await tx
      .select()
      .from(violationFindings)
      .where(inArray(violationFindings.id, order.findingIds))
    const problem = contentProblem(rule, order, findings)
    if (problem !== null) return err(problem)
    const blocked = await issueBlock(tx, order, value.issuedOn)
    if (blocked !== null) return err(blocked)
    const [issuer] = await tx.select().from(users).where(eq(users.id, actor.userId))
    const template = await publishedTemplate(tx, 'enforcement_order', signal)
    const bytes = await renderOrderPdf(
      {
        frame: await documentFrame(tx, {}, signal, store),
        number: order.number,
        rule,
        locationText: caseRow.locationText,
        findings,
        correctiveAction: order.correctiveAction,
        correctiveDeadline: order.correctiveDeadline,
        ceaseImmediately: order.ceaseImmediately,
        issuedOn: value.issuedOn,
        issuerName: issuer?.displayName ?? '',
        issuerTitle: designation?.title ?? 'Enforcement officer',
      },
      template,
    )
    const stored = await storeGeneratedBytes(tx, store, bytes, 'application/pdf', signal)
    const attached = await attachDocument(
      tx,
      actor,
      {
        target: { kind: 'enforcement_case', id: order.caseId },
        title: `Cease and desist order ${order.number}`,
        docKind: 'enforcement_letter',
        file: {
          sha256: stored.sha256,
          filename: `${order.number}.pdf`,
          contentType: 'application/pdf',
        },
      },
      signal,
    )
    const run = { actor, signal, now }
    await openOrder(tx, order, value.issuedOn, run)
    const issued = await issueMove(tx, order.id, value.issuedOn, run)
    if (!issued.ok) return issued
    await tx
      .update(enforcementOrders)
      .set({ issuedOn: value.issuedOn, issuedBy: actor.userId, documentId: attached.documentId })
      .where(eq(enforcementOrders.id, order.id))
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.order_issued',
        entityType: 'enforcement_order',
        entityId: order.id,
        after: { number: order.number, issuedOn: value.issuedOn, ruleKey: order.ruleKey },
      },
      signal,
    )
    return ok({ documentId: attached.documentId })
  })
}
