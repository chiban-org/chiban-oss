import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { applications } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import {
  lifecyclePath,
  lifecyclePathThrough,
  type PathStep,
  pathEnters,
} from '@/features/cutover/lifecyclePath'
import type { CutoverRow } from '@/features/cutover/parseRows'
import {
  type ApplicationMoveRequest,
  moveApplication,
} from '@/features/lifecycle/kinds/applicationMoves'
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

function outcomeLeadingTo(transition: LifecycleTransition, state: string) {
  if (transition.to === undefined || typeof transition.to === 'string') return undefined
  const outcomes = transition.to
  return Object.keys(outcomes).find((key) => outcomes[key] === state)
}

const NOT_CARRIED = ['state_not_carried']

function carriedPath(
  lifecycle: Lifecycle,
  row: CutoverRow,
  switches: Readonly<Record<string, boolean>>,
): PathStep[] | null {
  const direct = lifecyclePath(lifecycle, row.state, switches)
  const decided = lifecycle.states.filter((s) => s.category === 'decided').map((s) => s.key)
  if (row.decidedOn === null || direct === null || pathEnters(direct, decided)) return direct
  return lifecyclePathThrough(lifecycle, row.state, switches, decided)
}

async function keptDecisionDate(tx: Tx, applicationId: string, row: CutoverRow) {
  if (row.decidedOn === null) return true
  const [carried] = await tx
    .select({ decidedOn: applications.decidedOn })
    .from(applications)
    .where(eq(applications.id, applicationId))
  return carried?.decidedOn === row.decidedOn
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
  for (const { transition, to: target } of path) {
    const current = await loadCaseRow(tx, ref)
    if (current === null || transition.purpose === undefined) return NOT_CARRIED
    const outcome = outcomeLeadingTo(transition, target)
    const moved = await moveApplication(
      tx,
      actor,
      {
        applicationId,
        purpose: transition.purpose,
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
  if (last?.state !== row.state) return NOT_CARRIED
  return (await keptDecisionDate(tx, applicationId, row)) ? null : NOT_CARRIED
}
