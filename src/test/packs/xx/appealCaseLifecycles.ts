import type { Lifecycle, LifecycleState, LifecycleTransition } from '@/features/packs/schema'

const ACT = 'https://laws.example/vellmora/appeals-act'
export const xxAppealCite = (section: string) => ({
  label: `Vellmora Appeals Act ${section}`,
  url: ACT,
})
const cite = xxAppealCite

export const XX_REHEARING_VOTED = 'xx.rehearing_voted'
const BOARD = 'review_panel'

const lodged: LifecycleState = { key: 'lodged', label: 'Lodged', category: 'intake' }
const filed: LifecycleState = { key: 'filed', label: 'Filed', category: 'open' }
const withdrawn: LifecycleState = {
  key: 'withdrawn',
  label: 'Withdrawn',
  category: 'closed_other',
  terminal: true,
}

const fileMove: LifecycleTransition = {
  key: 'file',
  label: 'File the appeal',
  from: 'lodged',
  to: 'filed',
  action: { type: 'staff_action' },
  actors: ['official'],
}

const withdrawMove: LifecycleTransition = {
  key: 'withdraw',
  label: 'Withdraw',
  from: 'filed',
  to: 'withdrawn',
  action: { type: 'staff_action' },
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

export const XX_BOARD_APPEAL = appealLifecycle(
  'xx.board_appeal',
  [
    { key: 'decided', label: 'Decided', category: 'decided' },
    { key: 'upheld', label: 'Upheld', category: 'closed_approved', terminal: true },
    { key: 'revoked', label: 'Revoked', category: 'closed_other', terminal: true },
  ],
  [
    {
      key: 'decide',
      label: 'Board decision on the appeal',
      from: 'filed',
      to: 'decided',
      action: { type: 'body_vote', outcomes: ['granted', 'denied'], uncounted: true },
      actors: [BOARD],
      citation: cite('5'),
      effects: [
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
      action: { type: 'staff_action' },
      actors: ['official'],
      purpose: 'uphold',
    },
    {
      key: 'revoke_permit',
      label: 'Revoke the permit',
      from: ['filed', 'decided'],
      to: 'revoked',
      action: { type: 'staff_action' },
      actors: ['official'],
      purpose: 'overturn',
    },
  ],
)

export const XX_REHEARING = appealLifecycle(
  'xx.rehearing',
  [
    { key: 'granted', label: 'Rehearing granted', category: 'open' },
    { key: 'denied', label: 'Rehearing denied', category: 'decided' },
    { key: 'redecided', label: 'Decided again', category: 'decided' },
    { key: 'closed', label: 'Closed', category: 'closed_other', terminal: true },
  ],
  [
    {
      key: 'rule',
      label: 'Board vote on the motion',
      from: 'filed',
      to: { rehearing_granted: 'granted', rehearing_denied: 'denied' },
      action: {
        type: 'body_vote',
        outcomes: ['rehearing_granted', 'rehearing_denied'],
        uncounted: true,
      },
      actors: [BOARD],
      citation: cite('5'),
      effects: [
        {
          type: 'add_decision_node',
          kind: 'rehearing_outcome',
          parent: 'challenge_node',
          nodeOutcomes: { rehearing_granted: 'granted', rehearing_denied: 'denied' },
        },
        { type: 'emit_on_parent', event: XX_REHEARING_VOTED },
      ],
    },
    {
      key: 'redecide',
      label: 'Board decision after rehearing',
      from: 'granted',
      to: 'redecided',
      action: {
        type: 'body_vote',
        outcomes: ['approved', 'approved_with_conditions', 'denied'],
        uncounted: true,
      },
      actors: [BOARD],
      citation: cite('5'),
      effects: [{ type: 'add_decision_node', kind: 'appeals_decision' }],
    },
    {
      key: 'close',
      label: 'Close the motion',
      from: ['denied', 'redecided'],
      to: 'closed',
      action: { type: 'staff_action' },
      actors: ['official'],
    },
  ],
)

export const XX_COURT_PETITION = appealLifecycle(
  'xx.court_petition',
  [{ key: 'ruled', label: 'Ruled', category: 'closed_other', terminal: true }],
  [
    {
      key: 'rule',
      label: "Court's ruling",
      from: 'filed',
      to: 'ruled',
      action: { type: 'court_ruling', outcomes: ['affirmed', 'reversed', 'remanded', 'dismissed'] },
      actors: ['court'],
    },
  ],
)
