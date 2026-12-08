import type { DbOrTx } from '@/db/client'
import { isProjectParty } from '@/features/access/queries'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { CASE_KIND_HOOKS } from '@/features/lifecycle/kinds/registry'
import {
  outcomesStillOn,
  unavailableUnderOptionalStates,
} from '@/features/lifecycle/optionalStates'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { ENGINE_ONLY_PURPOSES } from '@/features/lifecycle/purposes'
import type { StepAction } from '@/features/lifecycle/steps/params'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { type CaseRow, loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { ENDING_ROLES } from '@/features/portal/endApplication'
import { caseTypeSettings } from './caseSwitches'
import { admissibleRange, type DateRange, rangeScopeOf } from './dateRange'
import type { AvailableMove } from './types'

function listedFrom(t: LifecycleTransition, state: string): boolean {
  return [t.from].flat().includes(state)
}

function switchedOn(t: LifecycleTransition, switches: Readonly<Record<string, boolean>>): boolean {
  return t.requiresSwitch === undefined || switches[t.requiresSwitch] === true
}

function personMayHold(t: LifecycleTransition): boolean {
  return t.purpose === undefined || !ENGINE_ONLY_PURPOSES.includes(t.purpose)
}

function toMove(
  t: LifecycleTransition,
  range: DateRange,
  graph: { lifecycle: Lifecycle; off: readonly string[] },
): AvailableMove {
  const def = STEP_TYPES[t.action.type]
  const action = t.action as StepAction
  const outcomes = outcomesStillOn(graph.lifecycle, t, def.outcomes(action), graph.off)
  return {
    transitionKey: t.key,
    label: t.label,
    stepType: t.action.type,
    outcomes,
    fields: def
      .fields(action)
      .map((f) =>
        f.key === 'outcome' && f.options !== undefined && outcomes !== null
          ? { ...f, options: f.options.filter((o) => outcomes.includes(o.value)) }
          : f,
      ),
    dateKey: def.dateKey,
    earliestOn: range.earliestOn,
    latestOn: range.latestOn,
    conditional: t.when !== undefined,
  }
}

async function viewerMay(
  db: DbOrTx,
  viewer: Actor,
  scope: { ref: CaseRef; row: CaseRow },
  signal: AbortSignal,
): Promise<(t: LifecycleTransition) => Promise<boolean>> {
  const { ref, row } = scope
  if (viewer.kind === 'staff') {
    const hook = CASE_KIND_HOOKS[ref.kind]
    return async (t) =>
      hook?.decidesStaffPermission?.(t) === true && hook.staffMayList !== undefined
        ? await hook.staffMayList(db, viewer, { ref, transition: t }, signal)
        : await hasCapability(
            db,
            viewer.userId,
            hook?.recorderCapability?.(t) ?? STEP_TYPES[t.action.type].capability,
            signal,
          )
  }
  const party =
    row.projectId !== null &&
    (await isProjectParty(db, viewer, row.projectId, [...ENDING_ROLES.withdraw], signal))
  return (t) => Promise.resolve(party && t.actors.includes('applicant'))
}

export async function availableMoves(
  db: DbOrTx,
  ref: CaseRef,
  viewer: Actor,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<AvailableMove[]> {
  const row = await loadCaseRow(db, ref)
  if (
    row === null ||
    row.lifecycleKey === null ||
    row.lifecycleVersion === null ||
    row.state === PRE_FILING_STATE
  ) {
    return []
  }
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const ranges = new Map<string, DateRange>()
  const rangeFor = async (t: LifecycleTransition): Promise<DateRange> => {
    const scope = rangeScopeOf(t)
    const key = JSON.stringify(scope)
    const known = ranges.get(key)
    if (known !== undefined) return known
    const range = await admissibleRange(db, ref, { now, signal }, scope)
    ranges.set(key, range)
    return range
  }
  const may = await viewerMay(db, viewer, { ref, row }, signal)
  const { switches, optionalStatesOff } = await caseTypeSettings(db, ref, signal)
  const moves: AvailableMove[] = []
  for (const t of lifecycle.transitions) {
    if (!listedFrom(t, row.state) || t.operationOfLaw !== undefined) continue
    if (!switchedOn(t, switches) || !personMayHold(t)) continue
    if (unavailableUnderOptionalStates(lifecycle, t, optionalStatesOff)) continue
    if (await may(t)) {
      moves.push(toMove(t, await rangeFor(t), { lifecycle, off: optionalStatesOff }))
    }
  }
  return moves
}
