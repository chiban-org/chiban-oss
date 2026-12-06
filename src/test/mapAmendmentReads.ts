import { and, asc, desc, eq, isNull, ne } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { appealNodes, auditLog, caseTransitions, clocks, feeAssessments } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'

export async function storedVote(
  db: Db,
  applicationId: string,
  transitionKey: string,
): Promise<Record<string, unknown>> {
  const [row] = await db
    .select({ payload: caseTransitions.payload })
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseId, applicationId),
        eq(caseTransitions.transitionKey, transitionKey),
        isNull(caseTransitions.supersededAt),
      ),
    )
    .orderBy(desc(caseTransitions.seq))
    .limit(1)
  return (row?.payload ?? {}) as Record<string, unknown>
}

export async function auditActions(db: Db, applicationId: string): Promise<string[]> {
  const rows = await db
    .select({ action: auditLog.action })
    .from(auditLog)
    .where(eq(auditLog.entityId, applicationId))
  return rows.map((r) => r.action)
}

export async function recordedOnOf(
  db: Db,
  applicationId: string,
  transitionKey: string,
): Promise<string> {
  const [row] = await db
    .select({ recordedAt: caseTransitions.recordedAt })
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseId, applicationId),
        eq(caseTransitions.transitionKey, transitionKey),
      ),
    )
    .orderBy(desc(caseTransitions.seq))
    .limit(1)
  return (row?.recordedAt.toISOString() ?? '').slice(0, 10)
}

export async function nodesWithIds(db: Db, applicationId: string) {
  const rows = await db
    .select()
    .from(appealNodes)
    .where(eq(appealNodes.applicationId, applicationId))
    .orderBy(asc(appealNodes.occurredOn))
  return rows.map((n) => ({
    kind: n.kind,
    occurredOn: n.occurredOn,
    outcome: n.outcome,
    caseTransitionId: n.caseTransitionId,
  }))
}

export async function operativeNodes(db: Db, applicationId: string) {
  const rows = await db
    .select()
    .from(appealNodes)
    .where(and(eq(appealNodes.applicationId, applicationId), isNull(appealNodes.supersededAt)))
    .orderBy(asc(appealNodes.occurredOn))
  return rows.map((n) => ({ kind: n.kind, occurredOn: n.occurredOn, outcome: n.outcome }))
}

export async function liveClockRows(db: Db, applicationId: string, ruleKey: string) {
  const rows = await db
    .select()
    .from(clocks)
    .where(
      and(
        clocksOfApplication(applicationId),
        eq(clocks.ruleKey, ruleKey),
        ne(clocks.status, 'superseded'),
      ),
    )
    .orderBy(asc(clocks.createdAt))
  return rows.map((c) => ({ startDate: c.startDate, currentDue: c.currentDue }))
}

export async function approvalAssessmentTotals(db: Db, applicationId: string): Promise<number[]> {
  const rows = await db
    .select({ total: feeAssessments.totalCents })
    .from(feeAssessments)
    .where(
      and(eq(feeAssessments.applicationId, applicationId), eq(feeAssessments.stage, 'at_approval')),
    )
    .orderBy(asc(feeAssessments.sequence))
  return rows.map((r) => r.total)
}
