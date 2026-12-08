import { and, asc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseHolds, clocks } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { isPastDue, requireDue } from '@/features/clocks/clockDue'
import { type CaseRef, caseLabel } from '@/features/lifecycle/caseRef'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import { addDays, type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { activeHolds, releaseHold } from './caseHolds'
import { HOLD_SYSTEM_ACTOR, holdKindOf } from './holdKindRules'

const OPEN = ['running', 'overdue'] as const

function elapsingRules(): Map<string, Set<string>> {
  const byRule = new Map<string, Set<string>>()
  for (const kind of loadPack().holdKinds ?? []) {
    for (const rule of kind.releaseOn?.clockElapses ?? []) {
      byRule.set(rule, new Set([...(byRule.get(rule) ?? []), kind.key]))
    }
  }
  return byRule
}

async function heldCases(tx: Tx, byRule: Map<string, Set<string>>, today: CivilDate) {
  const kinds = [...new Set([...byRule.values()].flatMap((s) => [...s]))]
  const rows = await tx
    .selectDistinct({ kind: caseHolds.caseKind, id: caseHolds.caseId })
    .from(caseHolds)
    .innerJoin(
      clocks,
      and(eq(clocks.caseKind, caseHolds.caseKind), eq(clocks.caseId, caseHolds.caseId)),
    )
    .where(
      and(
        isNull(caseHolds.releasedOn),
        inArray(caseHolds.holdKind, kinds),
        inArray(clocks.ruleKey, [...byRule.keys()]),
        inArray(clocks.status, [...OPEN]),
        lt(clocks.currentDue, today),
        gte(clocks.startDate, caseHolds.placedOn),
      ),
    )
    .orderBy(asc(caseHolds.caseId))
  return rows.map((r): CaseRef => ({ kind: r.kind, id: r.id }))
}

const later = (a: CivilDate, b: CivilDate) => (compareCivil(a, b) === 1 ? a : b)

async function elapsedClockIds(tx: Tx, ref: CaseRef, rules: readonly string[]) {
  const rows = await tx
    .select({ id: clocks.id })
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, ref.kind),
        eq(clocks.caseId, ref.id),
        inArray(clocks.ruleKey, [...rules]),
        inArray(clocks.status, [...OPEN]),
      ),
    )
    .orderBy(sql`${clocks.currentDue} asc nulls last`, asc(clocks.createdAt), asc(clocks.id))
    .for('update')
  return rows.map((r) => r.id)
}

async function releaseByClock(
  tx: Tx,
  ref: CaseRef,
  clock: typeof clocks.$inferSelect,
  signal: AbortSignal,
): Promise<Result<void, string>> {
  const pack = loadPack()
  const due = requireDue(clock)
  const held = (await activeHolds(tx, ref)).filter(
    (h) =>
      holdKindOf(pack, h.holdKind)?.releaseOn?.clockElapses?.includes(clock.ruleKey) === true &&
      compareCivil(h.placedOn as CivilDate, clock.startDate as CivilDate) !== 1,
  )
  for (const hold of held) {
    const released = await releaseHold(
      tx,
      {
        holdId: hold.id,
        releasedOn: later(addDays(due, 1), hold.placedOn as CivilDate),
        byTransitionId: null,
        source: `clock:${clock.ruleKey}`,
      },
      HOLD_SYSTEM_ACTOR,
      signal,
    )
    if (!released.ok) return err(released.error)
  }
  return ok(undefined)
}

async function releaseOnCase(
  tx: Tx,
  ref: CaseRef,
  scope: { byRule: Map<string, Set<string>>; today: CivilDate },
  signal: AbortSignal,
): Promise<Result<void, string>> {
  await lockClosuresShared(tx)
  await lockCaseRow(tx, ref)
  for (const id of await elapsedClockIds(tx, ref, [...scope.byRule.keys()])) {
    const [clock] = await tx.select().from(clocks).where(eq(clocks.id, id))
    const open = clock?.status === 'running' || clock?.status === 'overdue'
    if (clock === undefined || !open) continue
    if (!isPastDue(clock.currentDue, scope.today)) continue
    const released = await releaseByClock(tx, ref, clock, signal)
    if (!released.ok) return released
  }
  return ok(undefined)
}

export async function heldCaseRefs(tx: Tx, today: CivilDate): Promise<CaseRef[]> {
  const byRule = elapsingRules()
  return byRule.size === 0 ? [] : await heldCases(tx, byRule, today)
}

export async function releaseElapsedHoldsOf(
  tx: Tx,
  ref: CaseRef,
  today: CivilDate,
  signal: AbortSignal,
): Promise<string | null> {
  const byRule = elapsingRules()
  if (byRule.size === 0) return null
  const done = await transactionResult(tx, (sp) =>
    releaseOnCase(sp, ref, { byRule, today }, signal),
  )
  return done.ok ? null : `${caseLabel(ref)}: ${done.error}`
}
