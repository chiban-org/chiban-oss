import { and, eq, isNotNull, notInArray, or } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { cureNotices, enforcementCases, enforcementOrders, violationNotices } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { cureRuleByKey } from '@/features/enforcement/cureRules'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'
import { err, ok, type Result } from '@/types/result'

export async function applyCureProcedure(
  db: Db,
  actor: Actor,
  input: { caseId: string; ruleKey: string | null },
  signal: AbortSignal,
): Promise<
  Result<void, 'forbidden' | 'not_found' | 'unknown_rule' | 'notice_sent' | 'case_closed'>
> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
  if (!allowed.ok) return err('forbidden')
  if (input.ruleKey !== null && cureRuleByKey(input.ruleKey) === null) return err('unknown_rule')
  return await transactionResult(db, async (tx) => {
    await lockClosuresShared(tx)
    const [row] = await tx
      .select()
      .from(enforcementCases)
      .where(eq(enforcementCases.id, input.caseId))
      .for('update')
    if (row === undefined) return err('not_found')
    if ((TERMINAL_CATEGORIES as readonly string[]).includes(row.stateCategory)) {
      return err('case_closed')
    }
    if (await noticeOrOrderExists(tx, input.caseId)) return err('notice_sent')
    await tx
      .update(enforcementCases)
      .set({ cureRuleKey: input.ruleKey, updatedAt: new Date() })
      .where(eq(enforcementCases.id, input.caseId))
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.cure_procedure_set',
        entityType: 'enforcement_case',
        entityId: input.caseId,
        before: { cureRuleKey: row.cureRuleKey },
        after: { cureRuleKey: input.ruleKey },
      },
      signal,
    )
    return ok(undefined)
  })
}

async function noticeOrOrderExists(tx: Tx, caseId: string): Promise<boolean> {
  const [[cure], [violation], [order]] = await Promise.all([
    tx
      .select({ id: cureNotices.id })
      .from(cureNotices)
      .where(eq(cureNotices.caseId, caseId))
      .limit(1),
    tx
      .select({ id: violationNotices.id })
      .from(violationNotices)
      .where(eq(violationNotices.caseId, caseId))
      .limit(1),
    tx
      .select({ id: enforcementOrders.id })
      .from(enforcementOrders)
      .where(
        and(
          eq(enforcementOrders.caseId, caseId),
          or(
            isNotNull(enforcementOrders.issuedOn),
            notInArray(enforcementOrders.stateCategory, [...TERMINAL_CATEGORIES]),
          ),
        ),
      )
      .limit(1),
  ])
  return cure !== undefined || violation !== undefined || order !== undefined
}
