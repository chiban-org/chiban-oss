import type { Lifecycle } from '@/features/packs/schema'
import { XX_SR_CITATION } from './lifecycleRules'
import { XX_BOARD_KEY, XX_CORE_SHAPED_STATES, XX_CORE_SHAPED_TAIL } from './permitLifecycle'

const BOARD_KIND = 'review_panel'

export const XX_BOARD_LIFECYCLE: Lifecycle = {
  key: XX_BOARD_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'submitted',
  states: XX_CORE_SHAPED_STATES.map((s) =>
    s.key === 'submitted' || s.key === 'under_review' ? { ...s, authority: BOARD_KIND } : s,
  ),
  transitions: [
    {
      key: 'accept',
      label: 'Accept',
      from: 'submitted',
      to: 'under_review',
      action: { type: 'body_vote', outcomes: ['accepted'], uncounted: true },
      actors: [BOARD_KIND],
      purpose: 'accept',
      emits: ['application_accepted'],
    },
    {
      key: 'decide',
      label: 'Decide',
      from: 'under_review',
      to: { approved: 'decided', approved_with_conditions: 'decided', denied: 'denied' },
      action: { type: 'body_vote', outcomes: ['approved', 'approved_with_conditions', 'denied'] },
      actors: [BOARD_KIND],
      purpose: 'decide',
      emits: ['board_vote', 'final_action_taken'],
      citation: XX_SR_CITATION,
    },
    ...XX_CORE_SHAPED_TAIL.map((t) =>
      t.key === 'refuse_at_intake' ? { ...t, actors: [...t.actors, BOARD_KIND] } : t,
    ),
  ],
}
