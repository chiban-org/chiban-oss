import {
  distinguishingPurpose,
  entryOfState,
  READ_RECORDED_ENTRY,
} from '@/features/applications/applicationStage'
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

export interface PinnedMove {
  lifecycleKey: string
  lifecycleVersion: number
  transitionKey: string
}

interface PurposeEntries {
  byPurpose: Map<MovePurpose, PinnedState[]>
  recorded: PinnedState[]
  moves: Map<MovePurpose, PinnedMove[]>
}

const byPack = new WeakMap<Pack, PurposeEntries>()

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  map.set(key, [...(map.get(key) ?? []), value])
}

function purposeEntriesOf(pack: Pack): PurposeEntries {
  const found: PurposeEntries = { byPurpose: new Map(), recorded: [], moves: new Map() }
  for (const lifecycle of pack.lifecycles ?? []) {
    const at = { lifecycleKey: lifecycle.key, lifecycleVersion: lifecycle.version }
    for (const state of lifecycle.states) {
      const entry = entryOfState(lifecycle, state.key)
      const pinned = { ...at, state: state.key }
      if (entry === READ_RECORDED_ENTRY) found.recorded.push(pinned)
      else if (entry !== null) pushTo(found.byPurpose, entry, pinned)
    }
    for (const t of lifecycle.transitions) {
      const purpose = distinguishingPurpose(t.purpose)
      if (purpose !== null) pushTo(found.moves, purpose, { ...at, transitionKey: t.key })
    }
  }
  return found
}

function purposeEntries(): PurposeEntries {
  const pack = loadPack()
  const cached = byPack.get(pack) ?? purposeEntriesOf(pack)
  byPack.set(pack, cached)
  return cached
}

export function statesEnteredBy(purpose: MovePurpose): readonly PinnedState[] {
  return purposeEntries().byPurpose.get(purpose) ?? []
}

export function statesEnteredByRecordedMove(): readonly PinnedState[] {
  return purposeEntries().recorded
}

export function movesWithPurpose(purpose: MovePurpose): readonly PinnedMove[] {
  return purposeEntries().moves.get(purpose) ?? []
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
