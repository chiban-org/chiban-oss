import { type Lifecycle, PackManifestSchema, type StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'

const APPEALS_KIND = 'review_panel'
const PLANNING_KIND = 'land_board'

const toPlanning = (kind: string) => (kind === APPEALS_KIND ? PLANNING_KIND : kind)

function onPlanningBoard(lifecycle: Lifecycle): Lifecycle {
  return {
    ...lifecycle,
    states: lifecycle.states.map((s) =>
      s.authority === undefined ? s : { ...s, authority: toPlanning(s.authority) },
    ),
    transitions: lifecycle.transitions.map((t) => ({ ...t, actors: t.actors.map(toPlanning) })),
  }
}

export function xxWithoutAppealsBoard(): StatePack {
  const base = XX_PACK.manifest
  const manifest = PackManifestSchema.parse({
    ...base,
    boardTypes: base.boardTypes.filter((t) => t.function !== 'appeals'),
    classifications: base.classifications.map((c) =>
      c.boardKind === APPEALS_KIND ? { ...c, boardKind: PLANNING_KIND } : c,
    ),
    lifecycles: (base.lifecycles ?? []).map(onPlanningBoard),
  })
  return { ...XX_PACK, manifest }
}
