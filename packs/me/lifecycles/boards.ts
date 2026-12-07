import { ME_BOA_APPROVED } from '@packs/me/events'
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

function boardDecide(kind: string, citation: LifecycleCitation): LifecycleTransition {
  return {
    key: 'decide',
    label: 'Decide',
    from: 'under_review',
    to: DECISION_TARGETS,
    action: { type: 'body_vote', outcomes: DECISION_OUTCOMES, defeatedMotionOutcomes: ['denied'] },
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
  intake: LifecycleTransition[],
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
    transitions: [...intake, boardDecide(kind, decisionCitation), ...meCoreTail(citation, kind)],
  }
}

function boardAccept(kind: string): LifecycleTransition {
  return {
    key: 'accept',
    label: 'Accept',
    from: 'submitted',
    to: 'under_review',
    action: { type: 'body_vote', outcomes: ['accepted'], uncounted: true },
    actors: [kind],
    purpose: 'accept',
    emits: ['application_accepted'],
  }
}

export const ME_PLANNING_BOARD_LIFECYCLE: Lifecycle = boardLifecycle(
  ME_PLANNING_BOARD_KEY,
  PLANNING_KIND,
  TOWN_RULE,
  [boardAccept(PLANNING_KIND)],
)

export const ME_SUBDIVISION_LIFECYCLE: Lifecycle = boardLifecycle(
  ME_SUBDIVISION_KEY,
  PLANNING_KIND,
  TOWN_RULE,
  [boardAccept(PLANNING_KIND)],
  SUBDIVISION_CITATION,
)

const BOA_APPROVAL_EMITS = {
  approved: [ME_BOA_APPROVED],
  approved_with_conditions: [ME_BOA_APPROVED],
}

function withApprovalEvent(lifecycle: Lifecycle): Lifecycle {
  return {
    ...lifecycle,
    transitions: lifecycle.transitions.map((t) =>
      t.key === 'decide' ? { ...t, outcomeEmits: BOA_APPROVAL_EMITS } : t,
    ),
  }
}

const BOARD_OF_APPEALS_BASE: Lifecycle = boardLifecycle(
  ME_BOARD_OF_APPEALS_KEY,
  APPEALS_KIND,
  TOWN_RULE,
  [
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
    boardAccept(APPEALS_KIND),
  ],
  APPEALS_DECISION_CITATION,
)

export const ME_BOARD_OF_APPEALS_LIFECYCLE: Lifecycle = withApprovalEvent(BOARD_OF_APPEALS_BASE)
