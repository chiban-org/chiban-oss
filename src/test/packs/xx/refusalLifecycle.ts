import type { Lifecycle } from '@/features/packs/schema'
import { XX_SR_CITATION } from './lifecycleRules'
import { XX_AUTOMATIC_KEY } from './operationOfLaw'
import { XX_PERMIT_LIFECYCLE } from './permitLifecycle'

export const XX_REFUSAL_KEY = 'xx.refusal'
export const XX_REFUSED_STATE = 'refused_by_law'

export const XX_REFUSAL_LIFECYCLE: Lifecycle = {
  ...XX_PERMIT_LIFECYCLE,
  key: XX_REFUSAL_KEY,
  states: [
    ...XX_PERMIT_LIFECYCLE.states,
    {
      key: XX_REFUSED_STATE,
      label: 'Denied',
      category: 'closed_denied',
      terminal: true,
      portalLabel: 'Refused by operation of law',
    },
  ],
  transitions: [
    ...XX_PERMIT_LIFECYCLE.transitions,
    {
      key: 'refused_by_silence',
      label: 'Refused by silence',
      from: ['submitted', 'under_review'],
      to: { denied: XX_REFUSED_STATE },
      action: { type: 'staff_action', outcomes: ['denied'] },
      actors: ['operation_of_law'],
      emits: ['final_action_taken'],
      effects: [{ type: 'add_decision_node', kind: 'administrative_decision' }],
      operationOfLaw: {
        clock: XX_AUTOMATIC_KEY,
        trigger: 'on_elapse',
        select: [
          {
            when: [{ fact: 'clock', clock: XX_AUTOMATIC_KEY, status: 'elapsed' }],
            outcome: 'denied',
          },
        ],
        effectiveOn: 'fired_on',
      },
      citation: XX_SR_CITATION,
    },
  ],
}
