import type { Lifecycle, StatePack } from '@/features/packs/schema'
import { XX_APP_LIFECYCLES } from './appLifecycles'
import {
  XX_BOARD_CITY_KEY,
  XX_BOARD_CITY_LIFECYCLE,
  XX_TOWN_FACT_LIFECYCLES,
} from './townFactLifecycle'
import { xxPackWith } from './variants'

export const XX_CITY_FAST_TRACK_SWITCH = 'xx.city_fast_track'

const CITY_WITH_FAST_TRACK: Lifecycle = {
  ...XX_BOARD_CITY_LIFECYCLE,
  transitions: [
    ...XX_BOARD_CITY_LIFECYCLE.transitions,
    {
      key: 'fast_track',
      label: 'Fast track',
      from: 'submitted',
      to: 'under_review',
      action: { type: 'staff_action' },
      actors: ['official'],
      requiresSwitch: XX_CITY_FAST_TRACK_SWITCH,
    },
  ],
}

const BASE = XX_TOWN_FACT_LIFECYCLES.manifest

export const XX_FACT_CHOICE_FIT: StatePack = xxPackWith({
  manifest: {
    ...BASE,
    lifecycles: (BASE.lifecycles ?? []).map((l) =>
      l.key === XX_BOARD_CITY_KEY ? CITY_WITH_FAST_TRACK : l,
    ),
    switches: [
      ...(BASE.switches ?? []),
      { key: XX_CITY_FAST_TRACK_SWITCH, label: 'Fast track in the city', default: false },
    ],
  },
  pack: { ruleAreas: XX_APP_LIFECYCLES.ruleAreas },
})
