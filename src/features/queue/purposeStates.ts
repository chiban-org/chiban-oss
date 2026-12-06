import { stageOf } from '@/features/applications/applicationStage'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { loadPack, type Pack } from '@/features/packs/loadPack'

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
