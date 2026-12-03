import { and, eq, inArray, ne } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import { keysSatisfiedByRecommendation } from '@/features/clocks/ruleEngine'
import { startClocksFor } from '@/features/clocks/startClocks'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'

const OPEN_STATUSES = ['running', 'overdue'] as const

export type CommissionClock = typeof clocks.$inferSelect

function tieRuleKeys(): string[] {
  return loadPack()
    .rules.filter((r) => r.kind === 'clock' && r.startEvent === 'commission_tie_vote')
    .map((r) => r.key)
}

export async function commissionClocksOf(
  tx: DbOrTx,
  applicationId: string,
  statuses: readonly CommissionClock['status'][],
): Promise<CommissionClock[]> {
  const keys = keysSatisfiedByRecommendation(loadPack().rules)
  if (keys.length === 0) return []
  return await tx
    .select()
    .from(clocks)
    .where(
      and(
        eq(clocks.applicationId, applicationId),
        inArray(clocks.ruleKey, keys),
        inArray(clocks.status, [...statuses]),
      ),
    )
}

export async function openCommissionClocks(
  tx: Tx,
  applicationId: string,
): Promise<CommissionClock[]> {
  return await commissionClocksOf(tx, applicationId, OPEN_STATUSES)
}

async function markMet(tx: Tx, ids: string[], onDate: CivilDate): Promise<void> {
  if (ids.length === 0) return
  await tx.update(clocks).set({ status: 'met', metOn: onDate }).where(inArray(clocks.id, ids))
}

export async function applyRecommendationClocks(
  tx: Tx,
  input: { applicationId: string; votedOn: CivilDate; tie: boolean },
  signal: AbortSignal,
): Promise<void> {
  const open = await openCommissionClocks(tx, input.applicationId)
  if (!input.tie) {
    await markMet(
      tx,
      open.map((c) => c.id),
      input.votedOn,
    )
    await startClocksFor(tx, input.applicationId, 'recommendation_made', input.votedOn, signal)
    return
  }
  const tieKeys = tieRuleKeys()
  await markMet(
    tx,
    open.filter((c) => !tieKeys.includes(c.ruleKey)).map((c) => c.id),
    input.votedOn,
  )
  if (await hasTieClock(tx, input.applicationId, tieKeys)) return
  await startClocksFor(tx, input.applicationId, 'commission_tie_vote', input.votedOn, signal)
}

async function hasTieClock(tx: Tx, applicationId: string, tieKeys: string[]): Promise<boolean> {
  if (tieKeys.length === 0) return false
  const rows = await tx
    .select({ id: clocks.id })
    .from(clocks)
    .where(
      and(
        eq(clocks.applicationId, applicationId),
        inArray(clocks.ruleKey, tieKeys),
        ne(clocks.status, 'superseded'),
      ),
    )
  return rows.length > 0
}
