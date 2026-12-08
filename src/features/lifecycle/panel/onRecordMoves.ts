import type { DbOrTx } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { CASE_KIND_HOOKS } from '@/features/lifecycle/kinds/registry'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { caseTypeSettings } from '@/features/lifecycle/runner/caseSwitches'
import {
  admissibleRange,
  type DateRange,
  rangeScopeOf,
} from '@/features/lifecycle/runner/dateRange'
import type { AvailableMove } from '@/features/lifecycle/runner/types'
import type { StepAction } from '@/features/lifecycle/steps/params'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'

export function recordedByStaff(t: LifecycleTransition): boolean {
  return t.operationOfLaw?.trigger === 'on_record'
}

async function undatedRunningClocks(db: DbOrTx, ref: CaseRef): Promise<string[]> {
  return (await clocksForCase(db, ref))
    .filter((c) => c.status === 'running' && c.currentDue === null)
    .map((c) => c.ruleKey)
}

async function recordableNow(db: DbOrTx, ref: CaseRef): Promise<LifecycleTransition[]> {
  const row = await loadCaseRow(db, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return []
  if (row.state === PRE_FILING_STATE) return []
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const listed = lifecycle.transitions.filter(
    (t) => recordedByStaff(t) && [t.from].flat().includes(row.state),
  )
  if (listed.length === 0) return []
  const running = await undatedRunningClocks(db, ref)
  return listed.filter((t) => running.includes(t.operationOfLaw?.clock ?? ''))
}

function availableOf(t: LifecycleTransition, range: DateRange): AvailableMove {
  const def = STEP_TYPES[t.action.type]
  const action = t.action as StepAction
  return {
    transitionKey: t.key,
    label: t.label,
    stepType: t.action.type,
    outcomes: def.outcomes(action),
    fields: def.fields(action),
    dateKey: def.dateKey,
    earliestOn: range.earliestOn,
    latestOn: range.latestOn,
    conditional: t.when !== undefined,
  }
}

export async function onRecordMoves(
  db: DbOrTx,
  ref: CaseRef,
  viewer: Actor,
  run: { signal: AbortSignal; now: Date },
): Promise<AvailableMove[]> {
  if (ref.kind === 'application' || viewer.kind !== 'staff') return []
  const listed = await recordableNow(db, ref)
  if (listed.length === 0) return []
  const { signal } = run
  const { switches } = await caseTypeSettings(db, ref, signal)
  const hook = CASE_KIND_HOOKS[ref.kind]
  const moves: AvailableMove[] = []
  for (const t of listed) {
    if (t.requiresSwitch !== undefined && switches[t.requiresSwitch] !== true) continue
    const capability = hook?.recorderCapability?.(t) ?? STEP_TYPES[t.action.type].capability
    if (!(await hasCapability(db, viewer.userId, capability, signal))) continue
    moves.push(availableOf(t, await admissibleRange(db, ref, run, rangeScopeOf(t))))
  }
  return moves
}
