import type { DbOrTx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import type { GateResult } from '@/features/gates/evaluateGates'
import { type BlockedMove, blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { type ApplicationStatus, applicationStatusOf } from '@/features/lifecycle/caseStatus'
import { transitionSkipsGates } from '@/features/lifecycle/kinds/applicationChecks'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { availableMoves } from '@/features/lifecycle/runner/availableMoves'
import { caseTypeSettings } from '@/features/lifecycle/runner/caseSwitches'
import type { AvailableMove } from '@/features/lifecycle/runner/types'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { mappedStates } from '@/features/packs/schema/lifecycle'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { townToday } from '@/features/town/today'
import { gatesShown, withoutShownReasons } from '../appealHoldGate'
import { aheadMovesOf, nextStepMoves, type PlanSwitches, planPath } from './planPath'

export interface PlanInput {
  lifecycle: Lifecycle
  state: string
  switches: PlanSwitches
  path: string[]
  next: LifecycleTransition[]
  ahead: LifecycleTransition[]
  available: AvailableMove[]
  blocked: BlockedMove[]
  offeredMoves: AvailableMove[]
  blockedKeys: string[]
  gates: Map<string, GateResult[]>
  status: ApplicationStatus
  substep: string | null
  substeps: { key: string; label: string }[]
  closesOn: string
}

function enteredCategories(
  t: LifecycleTransition,
  lifecycle: Lifecycle,
  from: StateCategory,
): StateCategory[] {
  const targets = mappedStates(t.to)
  const categories = targets.map((state) => stateOf(lifecycle, state).category)
  return [...new Set(categories)].filter((category) => category !== from)
}

export interface PlanInputQuery {
  ref: CaseRef
  viewer: Actor
  signal: AbortSignal
  now: Date
  offered?: ReadonlySet<string> | null
}

export async function loadPlanInput(db: DbOrTx, query: PlanInputQuery): Promise<PlanInput | null> {
  const { ref, viewer, signal, now, offered = null } = query
  const row = await loadCaseRow(db, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return null
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const app = await loadApplicationContext(db, ref.id, signal)
  if (app === null) return null
  const settings = await caseTypeSettings(db, ref, signal)
  const { switches } = settings
  const path = planPath(lifecycle, row.state, settings)
  const next = nextStepMoves(lifecycle, path, settings)
  const ahead = aheadMovesOf(lifecycle, path, settings, 'issue').filter(
    (t) => !next.some((n) => n.key === t.key),
  )
  const keys = new Set(next.map((t) => t.key))
  const today = await townToday(db, now, signal)
  const gates = new Map<string, GateResult[]>()
  for (const t of [...next, ...ahead]) {
    if (transitionSkipsGates(t)) continue
    const found: GateResult[] = []
    for (const category of enteredCategories(t, lifecycle, row.stateCategory)) {
      found.push(
        ...(await db.transaction((tx) => gatesShown(tx, { app, to: category, today }, signal))),
      )
    }
    gates.set(t.key, found)
  }
  const offeredMoves = (await availableMoves(db, ref, viewer, signal, now)).filter(
    (m) => offered === null || offered.has(m.transitionKey),
  )
  const available = offeredMoves.filter((m) => keys.has(m.transitionKey))
  const allBlocked = await blockedMoves(db, ref, viewer, signal, now)
  const blocked = withoutShownReasons(
    allBlocked.filter((b) => keys.has(b.transitionKey)),
    gates,
  )
  return {
    lifecycle,
    state: row.state,
    switches,
    path,
    next,
    ahead,
    available,
    blocked,
    offeredMoves,
    blockedKeys: allBlocked.map((b) => b.transitionKey),
    gates,
    status: applicationStatusOf(app, app.hold),
    substep: app.substep,
    substeps: app.typeBody.workflow.substeps
      .filter((s) => s.state === row.state)
      .map((s) => ({ key: s.key, label: s.label })),
    closesOn: app.typeBody.workflow.closesOn,
  }
}
