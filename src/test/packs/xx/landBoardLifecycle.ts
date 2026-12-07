import type { Lifecycle, PackManifest } from '@/features/packs/schema'
import { XX_BOARD_LIFECYCLE } from './boardLifecycle'

const PANEL = 'review_panel'
const LAND = 'land_board'

export const XX_LAND_BOARD_KEY = 'xx.board_land'

export const XX_LAND_BOARD_LIFECYCLE: Lifecycle = {
  ...XX_BOARD_LIFECYCLE,
  key: XX_LAND_BOARD_KEY,
  states: XX_BOARD_LIFECYCLE.states.map((s) =>
    s.authority === PANEL ? { ...s, authority: LAND } : s,
  ),
  transitions: XX_BOARD_LIFECYCLE.transitions.map((t) =>
    t.actors.includes(PANEL) ? { ...t, actors: t.actors.map((a) => (a === PANEL ? LAND : a)) } : t,
  ),
}

export function withLandBoard(manifest: PackManifest): PackManifest {
  const lifecycles = manifest.lifecycles ?? []
  const named = manifest.classifications.some((c) => c.lifecycleKey === XX_LAND_BOARD_KEY)
  if (!named || lifecycles.some((l) => l.key === XX_LAND_BOARD_KEY)) return manifest
  return { ...manifest, lifecycles: [...lifecycles, XX_LAND_BOARD_LIFECYCLE] }
}
