import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import { loadPack } from '@/features/packs/loadPack'
import { err, ok, type Result } from '@/types/result'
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

export async function checkAdmission(scope: Scope): Promise<Result<RecorderPath, MoveError>> {
  const { tx, input, transition, row, signal, now } = scope
  const path = recorderMayRecord(input, transition)
  if (!(await recorderAdmitted(tx, path, { input, transition, row }, signal))) {
    return err('forbidden')
  }
  const loaded = loadPack()
  const switchOff =
    transition.requiresSwitch !== undefined &&
    !(loaded.switches ?? []).some((s) => s.key === transition.requiresSwitch && s.default)
  if (switchOff) return err('switch_off')
  if (await blockedByHold(tx, input.case, transition.key)) return err('blocked_by_hold')
  const byLaw = path === 'system_by_law'
  if (
    !byLaw &&
    !withinRange(
      await admissibleRange(tx, input.case, { now, signal }, rangeScopeOf(transition)),
      input.effectiveOn,
    )
  ) {
    return err('date_out_of_range')
  }
  if (transition.when !== undefined) {
    const ctx = await loadFactContext(tx, input.case, signal, {}, now)
    if (!evaluateCondition({ ...ctx, moveOn: input.effectiveOn }, transition.when)) {
      return err('condition_unmet')
    }
  }
  return ok(path)
}
