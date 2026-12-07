import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema'
import { KY_DIRECT_ISSUE_SWITCH } from '../switches'
import { KY_STATUTE_IDS, krs } from '../urls'
import { KY_DECISION_OUTCOMES, kyCoreStates, kyCoreTail, kyDecision } from './shared'

export const KY_PERMIT_KEY = 'ky.permit'
export const KY_ELECTRICAL_PERMIT_KEY = 'ky.electrical_permit'

const CITATION = { label: 'KRS 198B.060(9)', url: krs(KY_STATUTE_IDS.krs198B060) }

const NOTIFY_INCOMPLETE: LifecycleTransition = {
  key: 'notify_incomplete',
  label: 'Notify of an incomplete application',
  from: 'submitted',
  action: { type: 'letter' },
  actors: ['official'],
  purpose: 'notify_incomplete',
  emits: ['incomplete_notice_sent'],
}

function kyPermitLifecycle(key: string, intakeNotices: LifecycleTransition[]): Lifecycle {
  return {
    key,
    version: 1,
    caseKind: 'application',
    initial: 'submitted',
    states: kyCoreStates(null),
    transitions: [
      {
        key: 'start_review',
        label: 'Start review',
        from: 'submitted',
        to: 'under_review',
        action: { type: 'staff_action' },
        actors: ['official'],
        purpose: 'complete',
      },
      {
        key: 'complete',
        label: 'Find complete',
        from: 'submitted',
        action: { type: 'completeness' },
        actors: ['official'],
        when: { fact: 'event', event: 'application_completed', occurred: false },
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
      ...intakeNotices,
      ...kyCoreTail(CITATION),
    ],
  }
}

export const KY_PERMIT_LIFECYCLE: Lifecycle = kyPermitLifecycle(KY_PERMIT_KEY, [NOTIFY_INCOMPLETE])

export const KY_ELECTRICAL_PERMIT_LIFECYCLE: Lifecycle = kyPermitLifecycle(
  KY_ELECTRICAL_PERMIT_KEY,
  [],
)
