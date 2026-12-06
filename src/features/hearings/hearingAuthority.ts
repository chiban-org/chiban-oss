import type { ApplicationContext } from '@/features/applications/context'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack } from '@/features/packs/loadPack'
import type { BoardKind } from '@/features/packs/schema'

export function holdsHearingAuthority(app: ApplicationContext, boardKind: BoardKind): boolean {
  if (app.lifecycleKey === null || app.lifecycleVersion === null) return true
  const lifecycle = pinnedLifecycle(loadPack(), app.lifecycleKey, app.lifecycleVersion)
  return app.stateCategory === 'open' && stateOf(lifecycle, app.stateKey).authority === boardKind
}
