import type { HoldKind, Lifecycle, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { XX_ENFORCEMENT_LIFECYCLES } from '@/test/packs/xx/enforcementLifecycle'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { xxLifecycleWith } from '@/test/packs/xx/lifecycleVariants'

const FINE_ACT = { label: 'Vellmora Code Act 6', url: 'https://laws.example/vellmora/code-act' }
const FINED_STATES = ['violation_found', 'order_issued', 'in_court', 'resolved']

export const FINE_STAY = 'xx.fine_stay'

export const REDUCE_FINE_VOTE: LifecycleTransition = {
  key: 'reduce_fine_vote',
  label: 'Vote to reduce the fine',
  from: FINED_STATES,
  action: {
    type: 'body_vote',
    outcomes: ['reduced'],
    extraFields: [{ key: 'reduced_to', label: 'Reduced fine', type: 'money', required: true }],
  },
  actors: ['official'],
  effects: [{ type: 'reduce_fine', toField: 'reduced_to' }],
  citation: FINE_ACT,
}

const XX_FINED_ENFORCEMENT: Lifecycle[] = XX_ENFORCEMENT_LIFECYCLES.map((l) => ({
  ...l,
  transitions: [...l.transitions, REDUCE_FINE_VOTE],
}))

const FINE_STAY_KIND: HoldKind = {
  key: FINE_STAY,
  label: 'Fine stayed',
  pausesFineAccrual: true,
}

const base = XX_LIFECYCLE.manifest

export const XX_FINES_PACK: StatePack = xxLifecycleWith((l) => l, {
  lifecycles: [
    ...(base.lifecycles ?? []).filter((l) => l.caseKind !== 'enforcement_case'),
    ...XX_FINED_ENFORCEMENT,
  ],
  holdKinds: [...(base.holdKinds ?? []), FINE_STAY_KIND],
})
