import { stageOf } from '@/features/applications/applicationStage'
import { targetsOf } from '@/features/lifecycle/optionalStates'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { Lifecycle, LifecycleState } from '@/features/packs/schema/lifecycle'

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

const decidableByPack = new WeakMap<Pack, PinnedState[]>()

function personDecidesFrom(lifecycle: Lifecycle, state: LifecycleState): boolean {
  const category = new Map(lifecycle.states.map((s) => [s.key, s.category]))
  return lifecycle.transitions.some(
    (t) =>
      (Array.isArray(t.from) ? t.from : [t.from]).includes(state.key) &&
      t.actors.some((actor) => actor !== 'operation_of_law') &&
      targetsOf(t).some((to) => category.get(to) === 'decided'),
  )
}

function decidableStates(pack: Pack): PinnedState[] {
  return (pack.lifecycles ?? []).flatMap((lifecycle) =>
    lifecycle.states
      .filter((state) => state.category === 'open' && personDecidesFrom(lifecycle, state))
      .map((state) => ({
        lifecycleKey: lifecycle.key,
        lifecycleVersion: lifecycle.version,
        state: state.key,
      })),
  )
}

export function statesDecidedFrom(): readonly PinnedState[] {
  const pack = loadPack()
  const cached = decidableByPack.get(pack) ?? decidableStates(pack)
  decidableByPack.set(pack, cached)
  return cached
}
