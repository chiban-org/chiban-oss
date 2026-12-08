import { and, inArray, lt } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import type { ClockRow } from '@/features/clocks/adjustClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import type { ClockChange, VocabularySweep } from '@/features/lifecycle/vocabulary/types'
import { loadPack } from '@/features/packs/loadPack'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { RefundRule } from '@/features/packs/schema/vocabulary/refunds'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { namesClock, settleRefund } from './settleRefund'

const OPEN_CATEGORIES: readonly StateCategory[] = ['intake', 'open', 'decided']
const STILL_OPEN: readonly ClockRow['status'][] = ['running', 'overdue']

export function rulesWhen(
  rules: readonly RefundRule[] | undefined,
  when: RefundRule['when'],
): RefundRule[] {
  return (rules ?? []).filter((r) => r.when === when)
}

function refundsWhen(when: RefundRule['when']): RefundRule[] {
  return rulesWhen(loadPack().refunds, when)
}

function metLate(change: ClockChange): boolean {
  const { metOn, currentDue } = change.clock
  return (
    change.to === 'met' &&
    metOn !== null &&
    currentDue !== null &&
    compareCivil(metOn as CivilDate, currentDue as CivilDate) > 0
  )
}

async function stillOpen(tx: Tx, ref: CaseRef): Promise<boolean> {
  const row = await lockCaseRow(tx, ref)
  return row !== null && OPEN_CATEGORIES.includes(row.stateCategory)
}

async function settleNaming(
  tx: Tx,
  change: ClockChange,
  rules: readonly RefundRule[],
  signal: AbortSignal,
): Promise<void> {
  const ref: CaseRef = { kind: change.clock.caseKind, id: change.clock.caseId }
  for (const rule of rules) {
    if (!namesClock(rule, change.clock.ruleKey)) continue
    await settleRefund(tx, ref, { refundKey: rule.key, on: change.on }, signal)
  }
}

export async function settleMetLate(tx: Tx, change: ClockChange, signal: AbortSignal) {
  if (!metLate(change)) return
  await settleNaming(tx, change, refundsWhen('met_late'), signal)
  const elapsed = refundsWhen('elapsed_while_open').filter((r) =>
    namesClock(r, change.clock.ruleKey),
  )
  if (elapsed.length === 0) return
  if (!(await stillOpen(tx, { kind: change.clock.caseKind, id: change.clock.caseId }))) return
  await settleNaming(tx, change, elapsed, signal)
}

function elapsedClockKeys(): string[] {
  return [...new Set(refundsWhen('elapsed_while_open').flatMap((r) => r.clocks))]
}

async function elapsedClocks(tx: DbOrTx, keys: string[], today: CivilDate) {
  return await tx
    .select({ caseKind: clocks.caseKind, caseId: clocks.caseId, ruleKey: clocks.ruleKey })
    .from(clocks)
    .where(
      and(
        inArray(clocks.ruleKey, keys),
        inArray(clocks.status, [...STILL_OPEN]),
        lt(clocks.currentDue, today),
      ),
    )
}

export const REFUND_SWEEP: VocabularySweep = {
  async cases(tx, today) {
    const keys = elapsedClockKeys()
    if (keys.length === 0) return []
    const rows = await elapsedClocks(tx, keys, today)
    const seen = new Map(rows.map((r) => [`${r.caseKind}:${r.caseId}`, r]))
    return [...seen.values()].map((r) => ({ kind: r.caseKind, id: r.caseId }))
  },
  async sweepCase(tx, ref, today, signal) {
    if (!(await stillOpen(tx, ref))) return
    const elapsed = (await clocksForCase(tx, ref)).filter(
      (c) =>
        STILL_OPEN.includes(c.status) &&
        c.currentDue !== null &&
        compareCivil(c.currentDue as CivilDate, today) < 0,
    )
    for (const rule of refundsWhen('elapsed_while_open')) {
      if (!elapsed.some((c) => namesClock(rule, c.ruleKey))) continue
      await settleRefund(tx, ref, { refundKey: rule.key, on: today }, signal)
    }
  },
}
