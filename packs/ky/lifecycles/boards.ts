import type { Lifecycle } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from '../urls'
import { KY_DECISION_OUTCOMES, kyCoreStates, kyCoreTail, kyDecision } from './shared'

export const KY_BOARD_OF_ADJUSTMENT_KEY = 'ky.board_of_adjustment'
const BOARD_KIND = 'board_of_adjustment'

const CITATION = { label: 'KRS 100.347(1)', url: krs(KY_STATUTE_IDS.krs100347) }
const DECISION_CITATION = {
  label: 'KRS 100.241; KRS 100.237(1); KRS 100.257',
  url: krs(KY_STATUTE_IDS.krs100241),
}

export const KY_BOARD_OF_ADJUSTMENT_LIFECYCLE: Lifecycle = {
  key: KY_BOARD_OF_ADJUSTMENT_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'submitted',
  states: kyCoreStates(BOARD_KIND),
  transitions: [
    {
      key: 'open_hearing',
      label: 'Open the hearing',
      from: 'submitted',
      to: 'under_review',
      action: { type: 'hearing' },
      actors: [BOARD_KIND],
      purpose: 'open_hearing',
      emits: ['application_accepted'],
    },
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
    kyDecision(
      { type: 'body_vote', outcomes: KY_DECISION_OUTCOMES, defeatedMotionOutcomes: ['denied'] },
      BOARD_KIND,
      ['board_vote', 'final_action_taken'],
      DECISION_CITATION,
    ),
    ...kyCoreTail(CITATION, BOARD_KIND),
  ],
}
