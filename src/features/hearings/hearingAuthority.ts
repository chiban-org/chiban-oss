import type { ApplicationContext } from '@/features/applications/context'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack } from '@/features/packs/loadPack'
import type { BoardKind } from '@/features/packs/schema'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'

function opensHearingFrom(lifecycle: Lifecycle, state: string): boolean {
  return lifecycle.transitions.some(
    (t) =>
      (t.purpose === 'open_hearing' || t.purpose === 'accept') && [t.from].flat().includes(state),
  )
}

export function holdsHearingAuthority(app: ApplicationContext, boardKind: BoardKind): boolean {
  if (app.lifecycleKey === null || app.lifecycleVersion === null) return true
  const lifecycle = pinnedLifecycle(loadPack(), app.lifecycleKey, app.lifecycleVersion)
  if (stateOf(lifecycle, app.stateKey).authority !== boardKind) return false
  return (
    app.stateCategory === 'open' ||
    (app.stateCategory === 'intake' && opensHearingFrom(lifecycle, app.stateKey))
  )
}
