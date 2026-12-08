import type { Lifecycle, StatePack } from '@/features/packs/schema'
import { XX_ELECTION_MOVES, XX_ELECTION_PACK } from '@/test/packs/xx/election'

function recomputing(lifecycle: Lifecycle): Lifecycle {
  return {
    ...lifecycle,
    transitions: lifecycle.transitions.map((t) =>
      t.key === XX_ELECTION_MOVES.elect
        ? { ...t, action: { ...t.action, recompute: ['clock_lengths'] } }
        : t,
    ),
  }
}

export const XX_ELECTION_CLOCK_LENGTHS_PACK: StatePack = {
  ...XX_ELECTION_PACK,
  manifest: {
    ...XX_ELECTION_PACK.manifest,
    lifecycles: (XX_ELECTION_PACK.manifest.lifecycles ?? []).map(recomputing),
  },
}
