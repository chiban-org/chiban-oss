import { and, asc, eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { auditLog, caseHolds, holdPermitActions } from '@/db/schema'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'

export async function holdPermitActionRows(db: Db) {
  return await db.select().from(holdPermitActions)
}

export async function developmentCaseHoldsOf(db: Db, permit: string) {
  return await db
    .select({
      holdKind: caseHolds.holdKind,
      sourceId: caseHolds.sourceId,
      placedOn: caseHolds.placedOn,
      releasedOn: caseHolds.releasedOn,
      releaseSource: caseHolds.releaseSource,
    })
    .from(caseHolds)
    .where(
      and(
        eq(caseHolds.caseKind, 'application'),
        eq(caseHolds.caseId, permit),
        eq(caseHolds.sourceKind, 'development_hold'),
      ),
    )
    .orderBy(asc(caseHolds.placedOn))
}

export async function lastMoveOf(db: Db, permit: string) {
  const moves = await caseTransitionsFor(db, { kind: 'application', id: permit })
  const last = moves.at(-1)
  return last === undefined
    ? null
    : { transitionKey: last.transitionKey, effectiveOn: last.effectiveOn }
}

export async function holdAuditActionsOf(db: Db, permit: string): Promise<string[]> {
  const rows = await db
    .select({ action: auditLog.action })
    .from(auditLog)
    .where(and(eq(auditLog.entityType, 'application'), eq(auditLog.entityId, permit)))
    .orderBy(asc(auditLog.at))
  return rows.map((r) => r.action).filter((a) => a.startsWith('application.hold_'))
}
