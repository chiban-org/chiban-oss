import { and, eq, isNull } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import {
  outcomeLeadsOff,
  unavailableUnderOptionalStates,
} from '@/features/lifecycle/optionalStates'
import { loadPack } from '@/features/packs/loadPack'
import { err, ok, type Result } from '@/types/result'
import { caseTypeSettings } from './caseSwitches'
import { admissibleRange, rangeScopeOf, withinRange } from './dateRange'
import { type RecorderPath, recorderMayRecord } from './moveChecks'
import { recorderAdmitted } from './moveRecorder'
import type { Scope } from './moveScope'
import type { MoveError } from './types'

export async function blockedByHold(tx: Tx, ref: CaseRef, transitionKey: string): Promise<boolean> {
  const blocking = (loadPack().holdKinds ?? [])
    .filter((k) => k.blocksMoves?.includes(transitionKey))
    .map((k) => k.key)
  if (blocking.length === 0) return false
  return (await activeHolds(tx, ref)).some((h) => blocking.includes(h.holdKind))
}

async function dateAdmitted(scope: Scope, engine: boolean): Promise<boolean> {
  const { tx, input, transition, signal, now } = scope
  const range = await admissibleRange(tx, input.case, { now, signal }, rangeScopeOf(transition))
  return withinRange(engine ? { ...range, earliestOn: null } : range, input.effectiveOn)
}

async function lapseRecordedClock(scope: Scope): Promise<boolean> {
  const { tx, input, transition } = scope
  const ruleKey = transition.operationOfLaw?.clock
  if (ruleKey === undefined) return false
  const lapsed = await tx
    .update(clocks)
    .set({ status: 'lapsed' })
    .where(
      and(
        eq(clocks.caseKind, input.case.kind),
        eq(clocks.caseId, input.case.id),
        eq(clocks.ruleKey, ruleKey),
        eq(clocks.status, 'running'),
        isNull(clocks.currentDue),
      ),
    )
    .returning({ id: clocks.id })
  return lapsed.length > 0
}

export async function checkAdmission(scope: Scope): Promise<Result<RecorderPath, MoveError>> {
  const { tx, input, transition, row, signal, now, lifecycle } = scope
  const path = recorderMayRecord(input, transition)
  const checkedAs = path === 'staff_by_law' ? 'staff' : path
  if (!(await recorderAdmitted(tx, checkedAs, { input, transition, row }, signal))) {
    return err('forbidden')
  }
  const settings = await caseTypeSettings(tx, input.case, signal)
  const switchOff =
    transition.requiresSwitch !== undefined && settings.switches[transition.requiresSwitch] !== true
  if (switchOff) return err('switch_off')
  if (
    path !== 'system_by_law' &&
    unavailableUnderOptionalStates(lifecycle, transition, settings.optionalStatesOff)
  ) {
    return err('switch_off')
  }
  if (await blockedByHold(tx, input.case, transition.key)) return err('blocked_by_hold')
  if (path !== 'system_by_law' && !(await dateAdmitted(scope, path === 'system_engine'))) {
    return err('date_out_of_range')
  }
  if (transition.when !== undefined) {
    const ctx = await loadFactContext(tx, input.case, signal, {}, now)
    if (!evaluateCondition({ ...ctx, moveOn: input.effectiveOn }, transition.when)) {
      return err('condition_unmet')
    }
  }
  if (path === 'staff_by_law' && !(await lapseRecordedClock(scope))) return err('condition_unmet')
  return ok(path)
}

export async function checkTarget(
  scope: Scope,
  path: RecorderPath,
  target: string | null,
): Promise<Result<void, MoveError>> {
  if (path === 'system_by_law') return ok(undefined)
  const { optionalStatesOff } = await caseTypeSettings(scope.tx, scope.input.case, scope.signal)
  return outcomeLeadsOff(scope.lifecycle, scope.transition, target, optionalStatesOff)
    ? err('switch_off')
    : ok(undefined)
}
