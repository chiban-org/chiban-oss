import type { Lifecycle } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from '../urls'
import { KY_DECISION_OUTCOMES, kyCoreStates, kyCoreTail, kyDecision } from './shared'

export const KY_PLAT_KEY = 'ky.plat'
const BOARD_KIND = 'planning_commission'

const CITATION = { label: 'KRS 100.281(1)', url: krs(KY_STATUTE_IDS.krs100281) }

export const KY_PLAT_LIFECYCLE: Lifecycle = {
  key: KY_PLAT_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'submitted',
  states: kyCoreStates(BOARD_KIND),
  transitions: [
    {
      key: 'complete',
      label: 'Accept for review',
      from: 'submitted',
      to: 'under_review',
      action: { type: 'completeness' },
      actors: ['official'],
      purpose: 'complete',
    },
    kyDecision(
      { type: 'body_vote', outcomes: KY_DECISION_OUTCOMES, defeatedMotionOutcomes: ['denied'] },
      BOARD_KIND,
      ['board_vote', 'final_action_taken'],
      CITATION,
    ),
    ...kyCoreTail(CITATION),
  ],
}
