import { ME_URLS } from '@packs/me/rules/urls'
import type { Lifecycle } from '@/features/packs/schema'
import { type LifecycleCitation, ME_CORE_STATES, meCoreTail, meStaffIntake } from './shared'

export const ME_BUILDING_PERMIT_KEY = 'me.building_permit'
export const ME_REFUSED_STATE = 'refused_by_law'
export const ME_BP_DECISION_KEY = 'me.bp.decision'

const BUILDING_CITATION: LifecycleCitation = {
  label: '30-A MRSA §4103(3)',
  url: ME_URLS.title30Asec4103,
}

export const ME_BUILDING_PERMIT_LIFECYCLE: Lifecycle = {
  key: ME_BUILDING_PERMIT_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'submitted',
  states: [
    ...ME_CORE_STATES,
    {
      key: ME_REFUSED_STATE,
      label: 'Denied',
      category: 'closed_denied',
      terminal: true,
      portalLabel: 'Refused by operation of law',
    },
  ],
  transitions: [
    ...meStaffIntake(BUILDING_CITATION, false),
    ...meCoreTail(BUILDING_CITATION),
    {
      key: 'refused_by_silence',
      label: 'Refused by silence',
      from: ['submitted', 'under_review'],
      to: { denied: ME_REFUSED_STATE },
      action: { type: 'staff_action', outcomes: ['denied'] },
      actors: ['operation_of_law'],
      emits: ['final_action_taken'],
      effects: [{ type: 'add_decision_node', kind: 'administrative_decision' }],
      operationOfLaw: {
        clock: ME_BP_DECISION_KEY,
        trigger: 'on_elapse',
        select: [
          {
            when: [{ fact: 'clock', clock: ME_BP_DECISION_KEY, status: 'elapsed' }],
            outcome: 'denied',
          },
        ],
        effectiveOn: 'fired_on',
      },
      citation: BUILDING_CITATION,
    },
  ],
}
