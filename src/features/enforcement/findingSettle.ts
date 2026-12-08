import { and, eq, inArray, isNotNull, ne } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import {
  counselOutcomes,
  counselReferrals,
  cureNotices,
  type EnforcementStatus,
  enforcementCases,
  enforcementOrders,
  type FindingStatus,
  orderCourtSteps,
  violationFindings,
  violationNotices,
} from '@/db/schema'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { nowAfterLastMove, offersPurpose } from '@/features/enforcement/caseLifecycle'
import { mustMoveOrder, openOrder } from '@/features/enforcement/orderLifecycle'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { moveCase } from '@/features/lifecycle/kinds/moveCase'
import { townToday } from '@/features/town/today'

type CaseRow = typeof enforcementCases.$inferSelect

const WITHDRAWN_FINDING: FindingStatus = 'withdrawn'

async function somethingWentOut(tx: Tx, caseId: string): Promise<boolean> {
  const [notice] = await tx
    .select({ id: violationNotices.id })
    .from(violationNotices)
    .where(eq(violationNotices.caseId, caseId))
    .limit(1)
  if (notice !== undefined) return true
  const [cure] = await tx
    .select({ id: cureNotices.id })
    .from(cureNotices)
    .where(eq(cureNotices.caseId, caseId))
    .limit(1)
  if (cure !== undefined) return true
  const [order] = await tx
    .select({ id: enforcementOrders.id })
    .from(enforcementOrders)
    .where(and(eq(enforcementOrders.caseId, caseId), isNotNull(enforcementOrders.issuedOn)))
    .limit(1)
  return order !== undefined
}

async function discardDrafts(tx: Tx, actor: Actor, caseId: string, signal: AbortSignal) {
  const drafts = await tx
    .select()
    .from(enforcementOrders)
    .where(and(eq(enforcementOrders.caseId, caseId), eq(enforcementOrders.state, PRE_FILING_STATE)))
    .orderBy(enforcementOrders.id)
    .for('update')
  const run = { actor, signal, now: new Date() }
  for (const draft of drafts) {
    const today = await townToday(tx, run.now, signal)
    await openOrder(tx, draft, today, run)
    const moved = await mustMoveOrder(tx, draft.id, { purpose: 'discard', on: today }, run)
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.order_draft_discarded',
        entityType: 'enforcement_order',
        entityId: draft.id,
        before: { status: draft.state },
        after: { status: moved.state, reason: 'Every finding on the draft was withdrawn.' },
      },
      signal,
    )
  }
}

export async function returnCaseIfAllWithdrawn(
  tx: Tx,
  actor: Actor,
  caseRow: CaseRow,
  scope: { signal: AbortSignal; now: Date },
): Promise<EnforcementStatus> {
  if (!offersPurpose(caseRow, 'return_to_investigation')) return caseRow.status
  const [standing] = await tx
    .select({ id: violationFindings.id })
    .from(violationFindings)
    .where(
      and(
        eq(violationFindings.caseId, caseRow.id),
        ne(violationFindings.status, WITHDRAWN_FINDING),
      ),
    )
    .limit(1)
  if (standing !== undefined || (await somethingWentOut(tx, caseRow.id))) return caseRow.status
  await discardDrafts(tx, actor, caseRow.id, scope.signal)
  const moved = await moveCase(
    tx,
    actor,
    {
      case: { kind: 'enforcement_case', id: caseRow.id },
      purpose: 'return_to_investigation',
      kindInput: { note: 'Every finding was withdrawn.' },
    },
    scope.signal,
    await nowAfterLastMove(tx, caseRow.id, scope.now, scope.signal),
  )
  if (!moved.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'The case could not return to investigation', {
      error: moved.error,
    })
  }
  const [row] = await tx
    .select({ status: enforcementCases.status })
    .from(enforcementCases)
    .where(eq(enforcementCases.id, caseRow.id))
  return row?.status ?? caseRow.status
}

function allSettled(findingIds: readonly string[], statusOf: Map<string, string>): boolean {
  const statuses = findingIds.map((id) => statusOf.get(id) ?? 'open')
  return !statuses.includes('open') && statuses.includes('corrected')
}

const COUNSEL_JUDGMENTS = ['judgment_for_town', 'judgment_for_respondent'] as const

async function counselJudged(tx: Tx, caseId: string): Promise<boolean> {
  const [judged] = await tx
    .select({ id: counselOutcomes.id })
    .from(counselOutcomes)
    .innerJoin(counselReferrals, eq(counselReferrals.id, counselOutcomes.referralId))
    .where(
      and(
        eq(counselReferrals.caseId, caseId),
        inArray(counselOutcomes.kind, [...COUNSEL_JUDGMENTS]),
      ),
    )
    .limit(1)
  return judged !== undefined
}

export async function settleCompliedOrders(
  tx: Tx,
  actor: Actor,
  caseId: string,
  signal: AbortSignal,
): Promise<void> {
  const orders = await tx
    .select()
    .from(enforcementOrders)
    .where(and(eq(enforcementOrders.caseId, caseId), eq(enforcementOrders.stateCategory, 'active')))
    .orderBy(enforcementOrders.id)
    .for('update')
  if (orders.length === 0) return
  const findings = await tx
    .select({ id: violationFindings.id, status: violationFindings.status })
    .from(violationFindings)
    .where(eq(violationFindings.caseId, caseId))
  const statusOf = new Map(findings.map((f) => [f.id, f.status]))
  const judged = await tx
    .select({ orderId: orderCourtSteps.orderId })
    .from(orderCourtSteps)
    .where(
      and(
        inArray(
          orderCourtSteps.orderId,
          orders.map((o) => o.id),
        ),
        eq(orderCourtSteps.kind, 'judgment'),
      ),
    )
  if (await counselJudged(tx, caseId)) return
  const judgedIds = new Set(judged.map((j) => j.orderId))
  const run = { actor, signal, now: new Date() }
  for (const order of orders) {
    if (judgedIds.has(order.id) || !allSettled(order.findingIds, statusOf)) continue
    const today = await townToday(tx, run.now, signal)
    const moved = await mustMoveOrder(tx, order.id, { purpose: 'comply', on: today }, run)
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.order_complied',
        entityType: 'enforcement_order',
        entityId: order.id,
        before: { status: order.state },
        after: { status: moved.state, reason: 'Every finding on the order was corrected.' },
      },
      signal,
    )
  }
}
