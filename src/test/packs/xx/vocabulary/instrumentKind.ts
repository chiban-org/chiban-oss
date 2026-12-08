import type { Lifecycle, StatePack } from '@/features/packs/schema'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'

export const XX_INSTRUMENT: Lifecycle = {
  key: 'xx.instrument',
  version: 1,
  caseKind: 'recorded_instrument',
  initial: 'recorded',
  states: [
    { key: 'recorded', label: 'Recorded', category: 'open' },
    { key: 'released', label: 'Released', category: 'closed_other', terminal: true },
  ],
  transitions: [
    {
      key: 'release',
      label: 'Release the instrument',
      from: 'recorded',
      to: 'released',
      action: { type: 'staff_action' },
      actors: ['official'],
    },
  ],
}

export const XX_INSTRUMENT_PACK: StatePack = {
  ...XX_LIFECYCLE,
  manifest: {
    ...XX_LIFECYCLE.manifest,
    lifecycles: [...(XX_LIFECYCLE.manifest.lifecycles ?? []), XX_INSTRUMENT],
  },
}
