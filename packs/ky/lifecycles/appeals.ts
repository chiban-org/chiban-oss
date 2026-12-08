import type { Lifecycle, LifecycleState, LifecycleTransition } from '@/features/packs/schema'
import { NOTICE_RECEIVED_FIELD } from '@/features/packs/schema/appealRoutes'
import { KY_APPEAL_OF } from '../lifecycleRoles'
import { KY_STATUTE_IDS, krs } from '../urls'

export const KY_BOARD_APPEAL_KEY = 'ky.board_appeal'
export const KY_COURT_PETITION_KEY = 'ky.court_petition'
export const KY_APPEAL_OPENING = 'file'

const BOARD_KIND = 'board_of_adjustment'
const CITE_BOARD_APPEAL = { label: 'KRS 100.263', url: krs(KY_STATUTE_IDS.krs100263) }
const CITE_COURT = { label: 'KRS 100.347', url: krs(KY_STATUTE_IDS.krs100347) }
const STAFF = { type: 'staff_action' } as const

const lodged: LifecycleState = { key: 'lodged', label: 'Lodged', category: 'intake' }
const filed: LifecycleState = { key: 'filed', label: 'Filed', category: 'open' }
const withdrawn: LifecycleState = {
  key: 'withdrawn',
  label: 'Withdrawn',
  category: 'closed_other',
  terminal: true,
}

const fileMove: LifecycleTransition = {
  key: KY_APPEAL_OPENING,
  label: 'File the appeal',
  from: 'lodged',
  to: 'filed',
  action: {
    ...STAFF,
    extraFields: [
      {
        key: NOTICE_RECEIVED_FIELD,
        label: "Date the appellant received notice of the official's action",
        type: 'date',
        required: false,
      },
    ],
  },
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

function appealLifecycle(
  key: string,
  states: LifecycleState[],
  moves: LifecycleTransition[],
): Lifecycle {
  return {
    key,
    version: 1,
    caseKind: 'appeal',
    initial: 'lodged',
    states: [lodged, filed, ...states, withdrawn],
    transitions: [fileMove, ...moves, withdrawMove],
  }
}

export const KY_BOARD_APPEAL_LIFECYCLE = appealLifecycle(
  KY_BOARD_APPEAL_KEY,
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
      action: {
        type: 'body_vote',
        outcomes: ['granted', 'denied'],
        defeatedMotionOutcomes: ['denied'],
      },
      actors: [BOARD_KIND],
      citation: CITE_BOARD_APPEAL,
      effects: [
        {
          type: 'add_decision_node',
          kind: 'appeals_decision',
          parent: 'challenge_node',
          nodeOutcomes: { granted: 'approved' },
        },
        { type: 'emit_on_parent', event: 'board_vote', link: 'ky.heard_as' },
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
          link: KY_APPEAL_OF,
          transitions: ['issue', 'issue_at_counter'],
          transition: 'revoke',
          kindInput: { closureReason: 'revoked_on_appeal' },
          parentWhen: { fact: 'category', in: ['active'] },
        },
      ],
    },
  ],
)

export const KY_COURT_PETITION_LIFECYCLE = appealLifecycle(
  KY_COURT_PETITION_KEY,
  [{ key: 'ruled', label: 'Ruled', category: 'closed_other', terminal: true }],
  [
    {
      key: 'rule',
      label: "Court's ruling",
      from: 'filed',
      to: 'ruled',
      action: { type: 'court_ruling', outcomes: ['affirmed', 'reversed', 'remanded', 'dismissed'] },
      actors: ['court'],
      citation: CITE_COURT,
    },
  ],
)
