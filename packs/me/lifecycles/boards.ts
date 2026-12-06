import { ME_URLS, TOWN_RULE } from '@packs/me/rules/urls'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema'
import {
  DECISION_OUTCOMES,
  DECISION_TARGETS,
  type LifecycleCitation,
  ME_CORE_STATES,
  meCoreTail,
} from './shared'

export const ME_PLANNING_BOARD_KEY = 'me.planning_board'
export const ME_SUBDIVISION_KEY = 'me.subdivision'
export const ME_BOARD_OF_APPEALS_KEY = 'me.board_of_appeals'

const PLANNING_KIND = 'planning_board'
const APPEALS_KIND = 'zba'

const SUBDIVISION_CITATION: LifecycleCitation = {
  label: '30-A MRSA §4403(5)',
  url: ME_URLS.title30Asec4403,
}
const APPEALS_DECISION_CITATION: LifecycleCitation = {
  label: '30-A MRSA §4353(1), (4); §2691(3)(E)',
  url: ME_URLS.title30Asec4353,
}
const APPEALS_CITATION: LifecycleCitation = {
  label: '30-A MRSA §2691(3)(E)',
  url: ME_URLS.title30Asec2691,
}

function boardDecide(kind: string, citation: LifecycleCitation): LifecycleTransition {
  return {
    key: 'decide',
    label: 'Decide',
    from: 'under_review',
    to: DECISION_TARGETS,
    action: { type: 'body_vote', outcomes: DECISION_OUTCOMES },
    actors: [kind],
    purpose: 'decide',
    emits: ['board_vote', 'final_action_taken'],
    citation,
  }
}

function boardLifecycle(
  key: string,
  kind: string,
  citation: LifecycleCitation,
  intake: LifecycleTransition,
  decisionCitation: LifecycleCitation = citation,
): Lifecycle {
  return {
    key,
    version: 1,
    caseKind: 'application',
    initial: 'submitted',
    states: ME_CORE_STATES.map((s) =>
      s.key === 'submitted' || s.key === 'under_review' ? { ...s, authority: kind } : s,
    ),
    transitions: [intake, boardDecide(kind, decisionCitation), ...meCoreTail(citation, kind)],
  }
}

const PLANNING_ACCEPT: LifecycleTransition = {
  key: 'accept',
  label: 'Accept',
  from: 'submitted',
  to: 'under_review',
  action: { type: 'body_vote', outcomes: ['accepted'], uncounted: true },
  actors: [PLANNING_KIND],
  purpose: 'accept',
  emits: ['application_accepted'],
}

export const ME_PLANNING_BOARD_LIFECYCLE: Lifecycle = boardLifecycle(
  ME_PLANNING_BOARD_KEY,
  PLANNING_KIND,
  TOWN_RULE,
  PLANNING_ACCEPT,
)

export const ME_SUBDIVISION_LIFECYCLE: Lifecycle = boardLifecycle(
  ME_SUBDIVISION_KEY,
  PLANNING_KIND,
  TOWN_RULE,
  PLANNING_ACCEPT,
  SUBDIVISION_CITATION,
)

export const ME_BOARD_OF_APPEALS_LIFECYCLE: Lifecycle = boardLifecycle(
  ME_BOARD_OF_APPEALS_KEY,
  APPEALS_KIND,
  APPEALS_CITATION,
  {
    key: 'open_hearing',
    label: 'Open the hearing',
    from: 'submitted',
    to: 'under_review',
    action: { type: 'hearing' },
    actors: [APPEALS_KIND],
    purpose: 'open_hearing',
    emits: ['application_accepted'],
  },
  APPEALS_DECISION_CITATION,
)
