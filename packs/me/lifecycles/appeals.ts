import { ME_URLS } from '@packs/me/rules/urls'
import type { Lifecycle, LifecycleState, LifecycleTransition } from '@/features/packs/schema'
import type { LifecycleCitation } from './shared'

export const ME_BOARD_APPEAL_KEY = 'me.board_appeal'
export const ME_RECONSIDERATION_KEY = 'me.reconsideration'
export const ME_COURT_PETITION_KEY = 'me.court_petition'
export const ME_APPEAL_OF = 'me.appeal_of'
export const ME_HEARD_AS = 'me.heard_as'
export const ME_OPEN_APPEAL_WITH = 'file'

const BOARD = 'zba'
const STAFF = { type: 'staff_action' as const }
const SECTION_4353_1: LifecycleCitation = {
  label: '30-A MRSA §4353(1)',
  url: ME_URLS.title30Asec4353,
}
const SECTION_2691_F: LifecycleCitation = {
  label: '30-A MRSA §2691(3)(F)',
  url: ME_URLS.title30Asec2691,
}
const SECTION_2691_G: LifecycleCitation = {
  label: '30-A MRSA §2691(3)(G)',
  url: ME_URLS.title30Asec2691,
}

const lodged: LifecycleState = { key: 'lodged', label: 'Lodged', category: 'intake' }
const filed: LifecycleState = { key: 'filed', label: 'Filed', category: 'open' }
const withdrawn: LifecycleState = {
  key: 'withdrawn',
  label: 'Withdrawn',
  category: 'closed_other',
  terminal: true,
}

const fileMove: LifecycleTransition = {
  key: ME_OPEN_APPEAL_WITH,
  label: 'File the appeal',
  from: 'lodged',
  to: 'filed',
  action: STAFF,
  actors: ['official'],
}

const withdrawMove: LifecycleTransition = {
  key: 'withdraw',
  label: 'Withdraw',
  from: 'filed',
  to: 'withdrawn',
  action: STAFF,
  actors: ['official'],
  purpose: 'withdraw',
}

function appealLifecycle(key: string, states: LifecycleState[], moves: LifecycleTransition[]) {
  const lifecycle: Lifecycle = {
    key,
    version: 1,
    caseKind: 'appeal',
    initial: 'lodged',
    states: [lodged, filed, ...states, withdrawn],
    transitions: [fileMove, ...moves, withdrawMove],
  }
  return lifecycle
}

export const ME_BOARD_APPEAL_LIFECYCLE = appealLifecycle(
  ME_BOARD_APPEAL_KEY,
  [
    { key: 'decided', label: 'Decided', category: 'decided' },
    { key: 'upheld', label: 'Upheld', category: 'closed_approved', terminal: true },
    { key: 'revoked', label: 'Revoked', category: 'closed_other', terminal: true },
  ],
  [
    {
      key: 'decide',
      label: 'Board of Appeals decision on the appeal',
      from: 'filed',
      to: 'decided',
      action: { type: 'body_vote', outcomes: ['granted', 'denied'], uncounted: true },
      actors: [BOARD],
      citation: SECTION_4353_1,
      effects: [
        { type: 'emit_on_parent', event: 'board_vote', link: ME_HEARD_AS },
        {
          type: 'add_decision_node',
          kind: 'appeals_decision',
          parent: 'challenge_node',
          nodeOutcomes: { granted: 'approved' },
        },
      ],
    },
    {
      key: 'uphold_permit',
      label: 'Uphold the permit',
      from: ['filed', 'decided'],
      to: 'upheld',
      action: STAFF,
      actors: ['official'],
      purpose: 'uphold',
    },
    {
      key: 'revoke_permit',
      label: 'Revoke the permit',
      from: ['filed', 'decided'],
      to: 'revoked',
      action: STAFF,
      actors: ['official'],
      purpose: 'overturn',
      effects: [
        {
          type: 'reverse_parent',
          link: ME_APPEAL_OF,
          transitions: ['issue', 'issue_at_counter'],
          transition: 'revoke',
          kindInput: { closureReason: 'revoked_on_appeal' },
          parentWhen: { fact: 'category', in: ['active'] },
        },
      ],
    },
  ],
)

export const ME_RECONSIDERATION_LIFECYCLE = appealLifecycle(
  ME_RECONSIDERATION_KEY,
  [
    { key: 'reconsidered', label: 'Reconsidered', category: 'decided' },
    { key: 'reconsideration_refused', label: 'Reconsideration refused', category: 'decided' },
    { key: 'concluded', label: 'Closed', category: 'closed_other', terminal: true },
  ],
  [
    {
      key: 'rule',
      label: 'Board of Appeals vote on reconsideration',
      from: 'filed',
      to: { rehearing_granted: 'reconsidered', rehearing_denied: 'reconsideration_refused' },
      action: {
        type: 'body_vote',
        outcomes: ['rehearing_granted', 'rehearing_denied'],
        uncounted: true,
      },
      actors: [BOARD],
      citation: SECTION_2691_F,
      effects: [
        {
          type: 'add_decision_node',
          kind: 'rehearing_outcome',
          parent: 'challenge_node',
          nodeOutcomes: { rehearing_granted: 'granted', rehearing_denied: 'denied' },
        },
        { type: 'emit_on_parent', event: 'rehearing_vote' },
      ],
    },
    {
      key: 'close',
      label: 'Close the request',
      from: ['reconsidered', 'reconsideration_refused'],
      to: 'concluded',
      action: STAFF,
      actors: ['official'],
    },
  ],
)

export const ME_COURT_PETITION_LIFECYCLE = appealLifecycle(
  ME_COURT_PETITION_KEY,
  [{ key: 'ruled', label: 'Ruled', category: 'closed_other', terminal: true }],
  [
    {
      key: 'rule',
      label: "Superior Court's ruling",
      from: 'filed',
      to: 'ruled',
      action: { type: 'court_ruling', outcomes: ['affirmed', 'reversed', 'remanded', 'dismissed'] },
      actors: ['court'],
      citation: SECTION_2691_G,
    },
  ],
)

export const ME_APPEAL_LIFECYCLES: Lifecycle[] = [
  ME_BOARD_APPEAL_LIFECYCLE,
  ME_RECONSIDERATION_LIFECYCLE,
  ME_COURT_PETITION_LIFECYCLE,
]
