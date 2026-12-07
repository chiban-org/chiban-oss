import { stageOf } from '@/features/applications/applicationStage'
import { targetsOf } from '@/features/lifecycle/optionalStates'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { OnlyWhen } from '@/features/packs/schema/factConditions'
import type {
  Lifecycle,
  LifecycleState,
  LifecycleTransition,
} from '@/features/packs/schema/lifecycle'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

export interface PinnedState {
  lifecycleKey: string
  lifecycleVersion: number
  state: string
}

const byPack = new WeakMap<Pack, Map<MovePurpose, PinnedState[]>>()

function enteredByPurpose(pack: Pack): Map<MovePurpose, PinnedState[]> {
  const found = new Map<MovePurpose, PinnedState[]>()
  for (const lifecycle of pack.lifecycles ?? []) {
    for (const state of lifecycle.states) {
      const { entered } = stageOf({
        state: state.key,
        stateCategory: state.category,
        lifecycleKey: lifecycle.key,
        lifecycleVersion: lifecycle.version,
      })
      if (entered === null) continue
      found.set(entered, [
        ...(found.get(entered) ?? []),
        { lifecycleKey: lifecycle.key, lifecycleVersion: lifecycle.version, state: state.key },
      ])
    }
  }
  return found
}

export function statesEnteredBy(purpose: MovePurpose): readonly PinnedState[] {
  const pack = loadPack()
  const cached = byPack.get(pack) ?? enteredByPurpose(pack)
  byPack.set(pack, cached)
  return cached.get(purpose) ?? []
}

export interface DecisionStates {
  unconditional: readonly PinnedState[]
  conditional: readonly (PinnedState & { when: readonly OnlyWhen[] })[]
}

const DECISION_CATEGORIES: readonly StateCategory[] = [
  'decided',
  'closed_approved',
  'closed_denied',
]

const decisionsByPack = new WeakMap<Pack, DecisionStates>()

function isDecisionMove(lifecycle: Lifecycle, t: LifecycleTransition): boolean {
  if (t.purpose !== undefined && t.purpose !== 'decide') return false
  if (!t.actors.some((actor) => actor !== 'operation_of_law')) return false
  const category = new Map(lifecycle.states.map((s) => [s.key, s.category]))
  return targetsOf(t).some((to) => DECISION_CATEGORIES.some((c) => c === category.get(to)))
}

function decisionMovesFrom(lifecycle: Lifecycle, state: LifecycleState): LifecycleTransition[] {
  return lifecycle.transitions.filter(
    (t) =>
      (Array.isArray(t.from) ? t.from : [t.from]).includes(state.key) &&
      isDecisionMove(lifecycle, t),
  )
}

function decisionStatesOf(pack: Pack): DecisionStates {
  const unconditional: PinnedState[] = []
  const conditional: (PinnedState & { when: OnlyWhen[] })[] = []
  for (const lifecycle of pack.lifecycles ?? []) {
    for (const state of lifecycle.states.filter((s) => s.category === 'open')) {
      const moves = decisionMovesFrom(lifecycle, state)
      if (moves.length === 0) continue
      const pinned = {
        lifecycleKey: lifecycle.key,
        lifecycleVersion: lifecycle.version,
        state: state.key,
      }
      const when = moves.flatMap((t) => (t.when === undefined ? [] : [t.when]))
      if (when.length < moves.length) unconditional.push(pinned)
      else conditional.push({ ...pinned, when })
    }
  }
  return { unconditional, conditional }
}

export function statesDecidedFrom(): DecisionStates {
  const pack = loadPack()
  const cached = decisionsByPack.get(pack) ?? decisionStatesOf(pack)
  decisionsByPack.set(pack, cached)
  return cached
}
