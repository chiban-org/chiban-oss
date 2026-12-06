import type { DbOrTx } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import { unavailableUnderOptionalStates } from '@/features/lifecycle/optionalStates'
import { panelFormOf } from '@/features/lifecycle/panel/moveOwners'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { ENGINE_ONLY_PURPOSES } from '@/features/lifecycle/purposes'
import { availableMoves } from '@/features/lifecycle/runner/availableMoves'
import { caseTypeSettings } from '@/features/lifecycle/runner/caseSwitches'
import { loadPack } from '@/features/packs/loadPack'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { ApplicationContext } from './context'
import { type PlanSettings, planPath } from './plan/planPath'

export interface NextMove {
  targets: string[]
  issues: boolean
  offered: boolean
}

export interface PinnedMoves {
  lifecycle: Lifecycle
  settings: PlanSettings
  moves: NextMove[]
}

const BOARD_FORMS: readonly string[] = [
  'board_acceptance',
  'board_decision',
  'hearing',
  'certification',
]

function targetsOf(t: LifecycleTransition): string[] {
  if (t.to === undefined) return []
  return typeof t.to === 'string' ? [t.to] : [...new Set(Object.values(t.to))]
}

function bareMove(
  lifecycle: Lifecycle,
  t: LifecycleTransition,
  scope: { app: ApplicationContext; settings: PlanSettings },
): boolean {
  const { app, settings } = scope
  if (![t.from].flat().includes(app.stateKey) || t.operationOfLaw !== undefined) return false
  if (t.purpose !== undefined && ENGINE_ONLY_PURPOSES.includes(t.purpose)) return false
  if (t.requiresSwitch !== undefined && settings.switches[t.requiresSwitch] !== true) return false
  if (unavailableUnderOptionalStates(lifecycle, t, settings.optionalStatesOff)) return false
  return !BOARD_FORMS.includes(panelFormOf(t, app))
}

export async function pinnedNextMoves(
  db: DbOrTx,
  query: { app: ApplicationContext; viewer: Actor; signal: AbortSignal; now: Date },
): Promise<PinnedMoves | null> {
  const { app, viewer, signal, now } = query
  if (app.lifecycleKey === null || app.lifecycleVersion === null) return null
  const ref = { kind: 'application', id: app.id } as const
  const lifecycle = pinnedLifecycle(loadPack(), app.lifecycleKey, app.lifecycleVersion)
  const settings = await caseTypeSettings(db, ref, signal)
  const offered = new Set(
    (await availableMoves(db, ref, viewer, signal, now)).map((m) => m.transitionKey),
  )
  const moves = lifecycle.transitions
    .filter((t) => bareMove(lifecycle, t, { app, settings }))
    .map((t) => ({
      targets: targetsOf(t),
      issues: t.purpose === 'issue',
      offered: offered.has(t.key),
    }))
  return { lifecycle, settings, moves }
}

export function targetsOfMoves(moves: readonly NextMove[]): string[] {
  return [...new Set(moves.flatMap((m) => m.targets))]
}

export function targetsAhead(
  pinned: PinnedMoves | null,
  stateKey: string,
  board: boolean,
): string[] {
  if (pinned === null) return []
  const { lifecycle, settings } = pinned
  const path = planPath(lifecycle, stateKey, settings)
  const next = path[1]
  if (next === undefined) return []
  const category = (key: string) => lifecycle.states.find((s) => s.key === key)?.category
  if (board) return category(next) === 'decided' ? [] : [next]
  const issued = path.slice(2).find((key) => category(key) === 'active')
  return category(next) !== 'active' && issued !== undefined ? [next, issued] : [next]
}
