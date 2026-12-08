import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema'
import { KY_APPEAL_OF } from '../lifecycleRoles'
import { KY_STATUTE_IDS, krs } from '../urls'

export const KY_BUILDING_APPEAL_KEY = 'ky.building_appeal'

const STAFF = { action: { type: 'staff_action' as const }, actors: ['official'] }
const DECIDED_BY_BOARD = { label: 'KRS 198B.070(4)', url: krs(KY_STATUTE_IDS.krs198B070) }

const TRANSITIONS: LifecycleTransition[] = [
  { key: 'file', label: 'File the appeal', from: 'lodged', to: 'filed', ...STAFF },
  {
    key: 'uphold_permit',
    label: 'Uphold the permit',
    from: 'filed',
    to: 'upheld',
    purpose: 'uphold',
    citation: DECIDED_BY_BOARD,
    ...STAFF,
  },
  {
    key: 'revoke_permit',
    label: 'Revoke the permit',
    from: 'filed',
    to: 'revoked',
    purpose: 'overturn',
    citation: DECIDED_BY_BOARD,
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
    ...STAFF,
  },
  {
    key: 'withdraw',
    label: 'Withdraw',
    from: 'filed',
    to: 'withdrawn',
    purpose: 'withdraw',
    ...STAFF,
  },
]

export const KY_BUILDING_APPEAL_LIFECYCLE: Lifecycle = {
  key: KY_BUILDING_APPEAL_KEY,
  version: 1,
  label: 'Building code appeal to the local appeals board',
  caseKind: 'appeal',
  initial: 'lodged',
  states: [
    { key: 'lodged', label: 'Lodged', category: 'intake' },
    { key: 'filed', label: 'Filed', category: 'open' },
    { key: 'upheld', label: 'Upheld', category: 'closed_approved', terminal: true },
    { key: 'revoked', label: 'Revoked', category: 'closed_other', terminal: true },
    { key: 'withdrawn', label: 'Withdrawn', category: 'closed_other', terminal: true },
  ],
  transitions: TRANSITIONS,
}
