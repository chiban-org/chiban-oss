import type { Lifecycle } from '@/features/packs/schema'
import { KY_DIRECT_ISSUE_SWITCH } from '../switches'
import { KY_STATUTE_IDS, krs } from '../urls'
import { KY_DECISION_OUTCOMES, kyCoreStates, kyCoreTail, kyDecision } from './shared'

export const KY_PERMIT_KEY = 'ky.permit'

const CITATION = { label: 'KRS 198B.060(9)', url: krs(KY_STATUTE_IDS.krs198B060) }

export const KY_PERMIT_LIFECYCLE: Lifecycle = {
  key: KY_PERMIT_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'submitted',
  states: kyCoreStates(null),
  transitions: [
    {
      key: 'complete',
      label: 'Find complete',
      from: 'submitted',
      to: 'under_review',
      action: { type: 'completeness' },
      actors: ['official'],
      purpose: 'complete',
    },
    {
      key: 'issue_at_counter',
      label: 'Issue at the counter',
      from: 'submitted',
      to: 'issued',
      action: { type: 'staff_action' },
      actors: ['official'],
      purpose: 'issue',
      requiresSwitch: KY_DIRECT_ISSUE_SWITCH,
    },
    kyDecision(
      { type: 'staff_action', outcomes: KY_DECISION_OUTCOMES },
      'official',
      ['final_action_taken'],
      CITATION,
    ),
    {
      key: 'notify_incomplete',
      label: 'Notify of an incomplete application',
      from: 'submitted',
      action: { type: 'letter' },
      actors: ['official'],
      purpose: 'notify_incomplete',
      emits: ['incomplete_notice_sent'],
    },
    ...kyCoreTail(CITATION),
  ],
}
