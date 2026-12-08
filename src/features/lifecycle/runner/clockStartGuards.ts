import { and, eq, inArray, ne } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import type { ClockRow } from '@/features/clocks/adjustClock'
import { ONCE_PER_CASE_EVENTS } from '@/features/clocks/oncePerCase'
import { electedHearing } from '@/features/hearings/electedHearing'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { Pack } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export interface HearingState {
  scheduled: boolean
  heldOn: CivilDate | null
}

export async function hearingStateOf(
  tx: Tx,
  ref: CaseRef,
  rules: readonly ClockRule[],
): Promise<HearingState> {
  const dependent = rules.some((r) => r.onlyIfHearingScheduled === true)
  if (!dependent || ref.kind !== 'application') return { scheduled: false, heldOn: null }
  const elected = await electedHearing(tx, ref.id)
  return { scheduled: elected !== null, heldOn: elected?.firstHeldOn ?? null }
}

function perSourceKeys(pack: Pack): ReadonlySet<string> {
  return new Set(pack.rules.flatMap((r) => (r.kind === 'decision_delivery' ? [r.dueRuleKey] : [])))
}

async function startedBefore(
  tx: Tx,
  ref: CaseRef,
  ruleKey: string,
  startDate: CivilDate | null,
): Promise<boolean> {
  const [found] = await tx
    .select({ id: clocks.id })
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, ref.kind),
        eq(clocks.caseId, ref.id),
        eq(clocks.ruleKey, ruleKey),
        ...(startDate === null ? [] : [eq(clocks.startDate, startDate)]),
        ne(clocks.status, 'superseded'),
      ),
    )
    .limit(1)
  return found !== undefined
}

export async function alreadyStarted(
  tx: Tx,
  scope: { ref: CaseRef; pack: Pack; open: readonly ClockRow[] },
  rule: ClockRule,
  startDate: CivilDate,
  instanceKey?: string | null,
): Promise<boolean> {
  if (perSourceKeys(scope.pack).has(rule.key)) {
    return await startedBefore(tx, scope.ref, rule.key, startDate)
  }
  if (ONCE_PER_CASE_EVENTS.includes(rule.startEvent)) {
    return await startedBefore(tx, scope.ref, rule.key, null)
  }
  return scope.open.some(
    (c) =>
      c.ruleKey === rule.key &&
      c.status === 'running' &&
      (instanceKey === undefined || (c.instanceKey ?? null) === instanceKey),
  )
}

export async function meetIfHeld(tx: Tx, clockId: string, hearing: HearingState): Promise<void> {
  if (hearing.heldOn === null) return
  await tx
    .update(clocks)
    .set({ status: 'met', metOn: hearing.heldOn })
    .where(and(eq(clocks.id, clockId), inArray(clocks.status, ['running', 'overdue'])))
}
