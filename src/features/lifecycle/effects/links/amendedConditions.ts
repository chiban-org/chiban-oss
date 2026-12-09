import { and, eq, inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { applicationConditions, type DecisionCondition } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { conditionsOf } from '@/features/lifecycle/steps/bodyVoteRules'
import type { EffectContext } from '../types'

export const REMOVED_ON_APPEAL = 'Removed on appeal'

type ConditionRow = typeof applicationConditions.$inferSelect

function keyOf(text: string, blocks: boolean): string {
  return JSON.stringify([text.trim(), blocks])
}

function removedOnAppeal(row: ConditionRow): boolean {
  return row.status === 'waived' && row.statusReason === REMOVED_ON_APPEAL
}

export function amendingUser(ctx: EffectContext): string | null {
  if (ctx.recordedBy.kind !== 'system') return ctx.recordedBy.userId
  return ctx.decidedBy.kind === 'person' ? ctx.decidedBy.userId : null
}

function unmatched(
  amended: readonly DecisionCondition[],
  kept: readonly ConditionRow[],
): { added: DecisionCondition[]; dropped: ConditionRow[] } {
  const keptKeys = new Set(kept.map((r) => keyOf(r.textSnapshot, r.blocksIssuance)))
  const amendedKeys = new Set(amended.map((c) => keyOf(c.text, c.precedent)))
  return {
    added: amended.filter((c) => !keptKeys.has(keyOf(c.text, c.precedent))),
    dropped: kept.filter((r) => !amendedKeys.has(keyOf(r.textSnapshot, r.blocksIssuance))),
  }
}

export async function syncAmendedConditions(
  tx: Tx,
  parent: CaseRef,
  conditions: string,
  changedBy: string,
): Promise<void> {
  if (parent.kind !== 'application') return
  const rows = await tx
    .select()
    .from(applicationConditions)
    .where(eq(applicationConditions.applicationId, parent.id))
  const kept = rows.filter((r) => !removedOnAppeal(r))
  const { added, dropped } = unmatched(conditionsOf(conditions), kept)
  if (dropped.length > 0) {
    await tx
      .update(applicationConditions)
      .set({ status: 'waived', statusReason: REMOVED_ON_APPEAL, changedBy, changedAt: new Date() })
      .where(
        and(
          eq(applicationConditions.applicationId, parent.id),
          inArray(
            applicationConditions.id,
            dropped.map((r) => r.id),
          ),
        ),
      )
  }
  for (const c of added) {
    await tx.insert(applicationConditions).values({
      applicationId: parent.id,
      code: c.code,
      textSnapshot: c.text,
      blocksIssuance: c.precedent,
      changedBy,
    })
  }
}
