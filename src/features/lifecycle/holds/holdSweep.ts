import { and, asc, eq, inArray, isNull, lt } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseHolds, clocks } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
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
      ),
    )
    .orderBy(asc(caseHolds.caseId))
  return rows.map((r): CaseRef => ({ kind: r.kind, id: r.id }))
}

async function releaseOnCase(
  tx: Tx,
  ref: CaseRef,
  scope: { byRule: Map<string, Set<string>>; today: CivilDate },
  signal: AbortSignal,
): Promise<Result<void, string>> {
  await lockClosuresShared(tx)
  await lockCaseRow(tx, ref)
  const elapsed = await tx
    .select()
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, ref.kind),
        eq(clocks.caseId, ref.id),
        inArray(clocks.ruleKey, [...scope.byRule.keys()]),
        inArray(clocks.status, [...OPEN]),
      ),
    )
    .orderBy(asc(clocks.createdAt), asc(clocks.id))
    .for('update')
  const pack = loadPack()
  for (const clock of elapsed) {
    const due = clock.currentDue as CivilDate
    if (compareCivil(due, scope.today) !== -1) continue
    const held = (await activeHolds(tx, ref)).filter((h) =>
      holdKindOf(pack, h.holdKind)?.releaseOn?.clockElapses?.includes(clock.ruleKey),
    )
    for (const hold of held) {
      const released = await releaseHold(
        tx,
        {
          holdId: hold.id,
          releasedOn: addDays(due, 1),
          byTransitionId: null,
          source: `clock:${clock.ruleKey}`,
        },
        HOLD_SYSTEM_ACTOR,
        signal,
      )
      if (!released.ok) return err(released.error)
    }
  }
  return ok(undefined)
}

export async function releaseElapsedHolds(
  tx: Tx,
  today: CivilDate,
  signal: AbortSignal,
): Promise<string[]> {
  const byRule = elapsingRules()
  if (byRule.size === 0) return []
  const failures: string[] = []
  for (const ref of await heldCases(tx, byRule, today)) {
    signal.throwIfAborted()
    const done = await transactionResult(tx, (sp) =>
      releaseOnCase(sp, ref, { byRule, today }, signal),
    )
    if (!done.ok) failures.push(`${caseLabel(ref)}: ${done.error}`)
  }
  return failures
}
