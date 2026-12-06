import type { Lifecycle, StatePack } from '@/features/packs/schema'
import { XX_APP_LIFECYCLES } from './appLifecycles'
import { XX_OPTIONAL_LIFECYCLE, XX_OPTIONAL_STATES } from './optionalStateLifecycle'
import { xxPackWith } from './variants'

export const XX_STAFF_REVIEW_SKIPPABLE_SWITCH = 'xx.staff_review_skippable'
export const XX_ROUTE_MOVE = 'route_case'

const SKIP_WHEN_SWITCHED = {
  key: 'skip_staff_review',
  label: 'Skip staff review',
  from: 'submitted',
  to: 'under_review',
  action: { type: 'staff_action' as const },
  actors: ['official'],
  when: { fact: 'switch' as const, key: XX_STAFF_REVIEW_SKIPPABLE_SWITCH, is: true },
}

const ROUTE = {
  key: XX_ROUTE_MOVE,
  label: 'Route the case',
  from: 'submitted',
  to: { visit: 'site_visit', review: 'under_review' },
  action: { type: 'staff_action' as const, outcomes: ['visit', 'review'] },
  actors: ['official'],
}

const GRAPH_LIFECYCLE: Lifecycle = {
  ...XX_OPTIONAL_LIFECYCLE,
  transitions: [
    ...XX_OPTIONAL_LIFECYCLE.transitions.map((t) =>
      t.key === SKIP_WHEN_SWITCHED.key ? SKIP_WHEN_SWITCHED : t,
    ),
    ROUTE,
  ],
}

const BASE = XX_OPTIONAL_STATES.manifest

export const XX_GRAPH_AGREEMENT: StatePack = xxPackWith({
  manifest: {
    ...BASE,
    lifecycles: (BASE.lifecycles ?? []).map((l) =>
      l.key === GRAPH_LIFECYCLE.key ? GRAPH_LIFECYCLE : l,
    ),
    switches: [
      ...(BASE.switches ?? []),
      {
        key: XX_STAFF_REVIEW_SKIPPABLE_SWITCH,
        label: 'Staff review may be skipped',
        default: false,
      },
    ],
  },
  pack: { ruleAreas: XX_APP_LIFECYCLES.ruleAreas },
})
