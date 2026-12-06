import type { Tx } from '@/db/client'
import type { CoreState } from '@/features/applications/states'
import type { Actor } from '@/features/auth/actor'
import { lifecyclePath, lifecyclePathThrough, pathEnters } from '@/features/cutover/lifecyclePath'
import type { CutoverRow } from '@/features/cutover/parseRows'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { caseTypeSettings } from '@/features/lifecycle/runner/caseSwitches'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'

function dateIn(row: CutoverRow, lifecycle: Lifecycle, stateKey: string): CivilDate {
  const { category } = stateOf(lifecycle, stateKey)
  if (category === 'open') return row.completedDate ?? row.receivedDate
  if (category === 'decided') {
    return row.decidedOn ?? row.issuedOn ?? row.completedDate ?? row.receivedDate
  }
  return row.issuedOn ?? row.decidedOn ?? row.receivedDate
}

function outcomeLeadingTo(transition: LifecycleTransition, wanted: readonly string[]) {
  if (transition.to === undefined || typeof transition.to === 'string') return undefined
  const outcomes = transition.to
  return Object.keys(outcomes).find((key) => wanted.includes(outcomes[key] ?? ''))
}

function targetOf(transition: LifecycleTransition, outcome: string | undefined): string | null {
  if (typeof transition.to === 'string') return transition.to
  if (transition.to === undefined || outcome === undefined) return null
  return transition.to[outcome] ?? null
}

const NOT_CARRIED = ['state_not_carried']

function carriedPath(
  lifecycle: Lifecycle,
  row: CutoverRow,
  switches: Readonly<Record<string, boolean>>,
): LifecycleTransition[] | null {
  const direct = lifecyclePath(lifecycle, row.state, switches)
  const decided = lifecycle.states.filter((s) => s.category === 'decided').map((s) => s.key)
  if (row.decidedOn === null || direct === null || pathEnters(direct, decided)) return direct
  return lifecyclePathThrough(lifecycle, row.state, switches, decided) ?? direct
}

export async function carryLifecycleState(
  tx: Tx,
  actor: Actor,
  applicationId: string,
  row: CutoverRow,
  signal: AbortSignal,
  now: Date,
): Promise<string[] | null> {
  const ref = { kind: 'application', id: applicationId } as const
  const first = await loadCaseRow(tx, ref)
  if (first === null || first.lifecycleKey === null || first.lifecycleVersion === null) {
    return NOT_CARRIED
  }
  const lifecycle = pinnedLifecycle(loadPack(), first.lifecycleKey, first.lifecycleVersion)
  if (!lifecycle.states.some((s) => s.key === row.state)) {
    return [`State ${row.state} is not a state of ${lifecycle.key}.`]
  }
  const { switches } = await caseTypeSettings(tx, ref, signal)
  const path = carriedPath({ ...lifecycle, initial: first.state }, row, switches)
  if (path === null) return NOT_CARRIED
  for (const [index, transition] of path.entries()) {
    const current = await loadCaseRow(tx, ref)
    if (current === null || transition.purpose === undefined) return NOT_CARRIED
    const following = path[index + 1]
    const wanted = following === undefined ? [row.state] : [following.from].flat()
    const outcome = outcomeLeadingTo(transition, wanted)
    const target = targetOf(transition, outcome)
    if (target === null) return NOT_CARRIED
    const moved = await moveApplication(
      tx,
      actor,
      {
        applicationId,
        purpose: transition.purpose,
        coreTarget: target as CoreState,
        expectedRowVersion: current.rowVersion,
        effectiveOn: dateIn(row, lifecycle, target),
        cutover: true,
        ...(outcome === undefined ? {} : { outcome }),
      },
      signal,
      now,
    )
    if (!moved.ok) return NOT_CARRIED
  }
  const last = await loadCaseRow(tx, ref)
  return last?.state === row.state ? null : NOT_CARRIED
}
