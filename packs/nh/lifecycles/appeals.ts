import { RSA_676_5, RSA_677_2 } from '@packs/nh/rules/boardUrls'
import type { Lifecycle, LifecycleState, LifecycleTransition } from '@/features/packs/schema'
import type { OnlyWhen } from '@/features/packs/schema/factConditions'

export const NH_BOARD_APPEAL_KEY = 'nh.board_appeal'
export const NH_COMPONENT_APPEAL_KEY = 'nh.component_appeal'
export const NH_REHEARING_KEY = 'nh.rehearing'
export const NH_COMPONENT_REHEARING_KEY = 'nh.component_rehearing'
export const NH_COURT_PETITION_KEY = 'nh.court_petition'
export const NH_APPEAL_OF = 'nh.appeal_of'
export const NH_HEARD_AS = 'nh.heard_as'
export const NH_APPEAL_SUSPENSION = 'nh.appeal_suspension'
export const NH_APPEAL_SUSPENSION_RULE = 'nh.appeal.suspension'
export const NH_BOARD_APPEAL_OPEN_STATES = ['lodged', 'filed', 'decided']

const ZBA = 'zba'
const STAFF = { type: 'staff_action' as const }
const OFFICIAL = ['official']
const CITE_676_5 = { label: 'RSA 676:5', url: RSA_676_5 }
const CITE_677_2 = { label: 'RSA 677:2', url: RSA_677_2 }

const lodged: LifecycleState = { key: 'lodged', label: 'Lodged', category: 'intake' }
const withdrawn: LifecycleState = {
  key: 'withdrawn',
  label: 'Withdrawn',
  category: 'closed_other',
  terminal: true,
}

const PARENT_ACTIVE: OnlyWhen = { fact: 'category', in: ['active'] }
const SUSPENDS: OnlyWhen = [
  { fact: 'bound', rule: NH_APPEAL_SUSPENSION_RULE },
  { fact: 'hold', kind: NH_APPEAL_SUSPENSION, active: false },
  PARENT_ACTIVE,
]
type Effect = NonNullable<LifecycleTransition['effects']>[number]

const RELEASE: Effect = {
  type: 'resume_parent',
  holdKind: NH_APPEAL_SUSPENSION,
  link: NH_APPEAL_OF,
  ifActive: true,
}

function filing(to: string, effects: LifecycleTransition['effects'] = []): LifecycleTransition {
  return {
    key: 'file',
    label: 'File the appeal',
    from: 'lodged',
    to,
    action: STAFF,
    actors: OFFICIAL,
    ...(effects.length === 0 ? {} : { effects }),
  }
}

function withdrawal(from: string, effects: LifecycleTransition['effects'] = []) {
  const move: LifecycleTransition = {
    key: 'withdraw',
    label: 'Withdraw',
    from,
    to: 'withdrawn',
    action: STAFF,
    actors: OFFICIAL,
    purpose: 'withdraw',
    ...(effects.length === 0 ? {} : { effects }),
  }
  return move
}

function appealLifecycle(key: string, states: LifecycleState[], moves: LifecycleTransition[]) {
  const lifecycle: Lifecycle = {
    key,
    version: 1,
    caseKind: 'appeal',
    initial: 'lodged',
    states: [lodged, ...states, withdrawn],
    transitions: moves,
  }
  return lifecycle
}

export const NH_BOARD_APPEAL_LIFECYCLE = appealLifecycle(
  NH_BOARD_APPEAL_KEY,
  [
    { key: 'filed', label: 'Filed', category: 'open' },
    { key: 'decided', label: 'Decided by the board', category: 'decided' },
    { key: 'upheld', label: 'Permit upheld', category: 'closed_approved', terminal: true },
    { key: 'revoked', label: 'Permit revoked', category: 'closed_other', terminal: true },
  ],
  [
    filing('filed', [
      {
        type: 'suspend_parent',
        holdKind: NH_APPEAL_SUSPENSION,
        link: NH_APPEAL_OF,
        parentWhen: SUSPENDS,
      },
    ]),
    {
      key: 'decide',
      label: 'Board decision on the appeal',
      from: 'filed',
      to: 'decided',
      action: { type: 'body_vote', outcomes: ['approved', 'denied'], uncounted: true },
      actors: [ZBA],
      citation: CITE_676_5,
      effects: [
        { type: 'add_decision_node', kind: 'appeals_decision', parent: 'challenge_node' },
        { type: 'emit_on_parent', event: 'board_vote', link: NH_HEARD_AS },
      ],
    },
    {
      key: 'uphold_permit',
      label: 'Uphold the permit',
      from: ['filed', 'decided'],
      to: 'upheld',
      action: STAFF,
      actors: OFFICIAL,
      purpose: 'uphold',
      effects: [RELEASE],
    },
    {
      key: 'revoke_permit',
      label: 'Revoke the permit',
      from: ['filed', 'decided'],
      to: 'revoked',
      action: STAFF,
      actors: OFFICIAL,
      purpose: 'overturn',
      effects: [
        {
          type: 'reverse_parent',
          link: NH_APPEAL_OF,
          transitions: ['issue', 'issue_at_counter'],
          transition: 'revoke',
          kindInput: { closureReason: 'revoked_on_appeal' },
          parentWhen: PARENT_ACTIVE,
        },
      ],
    },
    withdrawal('filed', [RELEASE]),
  ],
)

export const NH_COMPONENT_APPEAL_LIFECYCLE = appealLifecycle(
  NH_COMPONENT_APPEAL_KEY,
  [
    { key: 'component_filed', label: 'Filed', category: 'open' },
    { key: 'component_decided', label: 'Decided by the board', category: 'decided' },
    { key: 'component_closed', label: 'Closed', category: 'closed_other', terminal: true },
  ],
  [
    filing('component_filed'),
    {
      key: 'decide',
      label: 'Board decision on the zoning component',
      from: 'component_filed',
      to: 'component_decided',
      action: { type: 'body_vote', outcomes: ['granted', 'denied'], uncounted: true },
      actors: [ZBA],
      citation: CITE_676_5,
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
      key: 'close',
      label: 'Close the appeal',
      from: 'component_decided',
      to: 'component_closed',
      action: STAFF,
      actors: OFFICIAL,
    },
    withdrawal('component_filed'),
  ],
)

const rehearingLifecycle = (key: string, redecisionEffects: Effect[]) =>
  appealLifecycle(
    key,
    [
      { key: 'motion_filed', label: 'Filed', category: 'open' },
      { key: 'granted', label: 'Rehearing granted', category: 'open' },
      { key: 'rehearing_denied', label: 'Rehearing denied', category: 'decided' },
      { key: 'redecided', label: 'Decided after rehearing', category: 'decided' },
      { key: 'motion_closed', label: 'Closed', category: 'closed_other', terminal: true },
    ],
    [
      filing('motion_filed'),
      {
        key: 'rule',
        label: 'Board vote on the motion for rehearing',
        from: 'motion_filed',
        to: { rehearing_granted: 'granted', rehearing_denied: 'rehearing_denied' },
        action: {
          type: 'body_vote',
          outcomes: ['rehearing_granted', 'rehearing_denied'],
          uncounted: true,
        },
        actors: [ZBA],
        citation: CITE_677_2,
        effects: [
          {
            type: 'add_decision_node',
            kind: 'rehearing_outcome',
            parent: 'challenge_node',
            nodeOutcomes: { rehearing_granted: 'granted', rehearing_denied: 'denied' },
          },
          { type: 'emit_on_parent', event: 'rehearing_vote', outcomes: ['rehearing_denied'] },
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
        actors: [ZBA],
        citation: CITE_677_2,
        effects: [{ type: 'add_decision_node', kind: 'appeals_decision' }, ...redecisionEffects],
      },
      {
        key: 'close',
        label: 'Close the motion',
        from: ['rehearing_denied', 'redecided'],
        to: 'motion_closed',
        action: STAFF,
        actors: OFFICIAL,
      },
      withdrawal('motion_filed'),
    ],
  )

export const NH_REHEARING_LIFECYCLE = rehearingLifecycle(NH_REHEARING_KEY, [
  { type: 'emit_on_parent', event: 'board_vote' },
])

export const NH_COMPONENT_REHEARING_LIFECYCLE = rehearingLifecycle(NH_COMPONENT_REHEARING_KEY, [])

export const NH_COURT_PETITION_LIFECYCLE = appealLifecycle(
  NH_COURT_PETITION_KEY,
  [
    { key: 'petition_filed', label: 'Filed', category: 'open' },
    { key: 'ruled', label: 'Ruled', category: 'closed_other', terminal: true },
  ],
  [
    filing('petition_filed'),
    {
      key: 'rule',
      label: "Court's ruling",
      from: 'petition_filed',
      to: 'ruled',
      action: { type: 'court_ruling', outcomes: ['affirmed', 'reversed', 'remanded', 'dismissed'] },
      actors: ['court'],
    },
    withdrawal('petition_filed'),
  ],
)

export const NH_APPEAL_LIFECYCLES: Lifecycle[] = [
  NH_BOARD_APPEAL_LIFECYCLE,
  NH_COMPONENT_APPEAL_LIFECYCLE,
  NH_REHEARING_LIFECYCLE,
  NH_COMPONENT_REHEARING_LIFECYCLE,
  NH_COURT_PETITION_LIFECYCLE,
]
