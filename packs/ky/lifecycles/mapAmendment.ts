import type { Lifecycle, LifecycleState } from '@/features/packs/schema'
import { KY_MA_LATE_MOVES } from './mapAmendmentLate'
import { KY_MA_MOVES } from './mapAmendmentMoves'

export const KY_MA_LIFECYCLE_KEY = 'ky.map_amendment'

const STATES: LifecycleState[] = [
  { key: 'filed', label: 'Filed', category: 'intake' },
  {
    key: 'commission_review',
    label: 'Commission review',
    category: 'open',
    authority: 'planning_commission',
  },
  { key: 'tied', label: 'Commission tie', category: 'open', authority: 'planning_commission' },
  {
    key: 'awaiting_legislative_body',
    label: 'Awaiting transmittal',
    category: 'open',
    authority: 'planning_commission',
  },
  {
    key: 'with_legislative_body',
    label: 'With the legislative body',
    category: 'open',
    authority: 'legislative_body',
  },
  { key: 'adopted', label: 'Adopted', category: 'decided', authority: 'legislative_body' },
  {
    key: 'final_by_law',
    label: 'Final by operation of law',
    category: 'decided',
    portalLabel: 'Became final by operation of law',
  },
  {
    key: 'denied',
    label: 'Denied',
    category: 'closed_denied',
    terminal: true,
    authority: 'legislative_body',
  },
  {
    key: 'denied_by_law',
    label: 'Disapproval final by operation of law',
    category: 'closed_denied',
    terminal: true,
    portalLabel: 'Became final by operation of law',
  },
  { key: 'closed', label: 'Closed', category: 'closed_approved', terminal: true },
  { key: 'withdrawn', label: 'Withdrawn', category: 'closed_other', terminal: true },
]

export const KY_MAP_AMENDMENT_LIFECYCLE: Lifecycle = {
  key: KY_MA_LIFECYCLE_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'filed',
  states: STATES,
  transitions: [...KY_MA_MOVES, ...KY_MA_LATE_MOVES],
}
