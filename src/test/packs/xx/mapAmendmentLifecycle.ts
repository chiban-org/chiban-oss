import type { Lifecycle, LifecycleState, PackEvent } from '@/features/packs/schema'
import { XX_MA_EVENTS, XX_MA_LIFECYCLE_KEY } from './mapAmendmentKeys'
import { XX_MA_LATE_MOVES } from './mapAmendmentLate'
import { XX_MA_MOVES } from './mapAmendmentMoves'

const STATES: LifecycleState[] = [
  { key: 'filed', label: 'Filed', category: 'intake' },
  {
    key: 'commission_review',
    label: 'Commission review',
    category: 'open',
    authority: 'land_board',
  },
  { key: 'tied', label: 'Commission tie', category: 'open', authority: 'land_board' },
  {
    key: 'awaiting_legislative_body',
    label: 'Awaiting transmittal',
    category: 'open',
    authority: 'land_board',
  },
  {
    key: 'with_legislative_body',
    label: 'With the legislative body',
    category: 'open',
    authority: 'council',
  },
  { key: 'adopted', label: 'Adopted', category: 'decided', authority: 'council' },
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
    authority: 'council',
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

export const XX_MAP_AMENDMENT_LIFECYCLE: Lifecycle = {
  key: XX_MA_LIFECYCLE_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'filed',
  states: STATES,
  transitions: [...XX_MA_MOVES, ...XX_MA_LATE_MOVES],
}

export const XX_MA_PACK_EVENTS: PackEvent[] = [
  { key: XX_MA_EVENTS.recommendationMade, label: 'Recommendation made' },
  { key: XX_MA_EVENTS.recommendationVoted, label: 'Commission recommendation voted' },
  { key: XX_MA_EVENTS.tieVote, label: 'Commission tie vote' },
  { key: XX_MA_EVENTS.forwarded, label: 'Forwarded without a recommendation' },
  { key: XX_MA_EVENTS.recommendedApproval, label: 'Commission recommended approval' },
  {
    key: XX_MA_EVENTS.recommendedConditions,
    label: 'Commission recommended approval with conditions',
  },
  { key: XX_MA_EVENTS.recommendedDisapproval, label: 'Commission recommended disapproval' },
  { key: XX_MA_EVENTS.transmitted, label: 'Sent to the legislative body' },
  { key: XX_MA_EVENTS.reviewRequested, label: 'Review by the legislative body requested' },
]
