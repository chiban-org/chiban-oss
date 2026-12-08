import type { LinkKind } from '@/features/packs/schema'

export const NH_CASE_LINK_KINDS: LinkKind[] = [
  {
    key: 'nh.order_of',
    label: 'Order of',
    shape: 'child',
    from: 'enforcement_order',
    to: 'enforcement_case',
  },
  {
    key: 'nh.inspection_of',
    label: 'Inspection of',
    shape: 'child',
    from: 'inspection',
    to: 'application',
  },
  {
    key: 'nh.order_appeal_of',
    label: 'Appeal of',
    shape: 'child',
    from: 'appeal',
    to: 'enforcement_order',
    targetsMove: true,
    mayReopen: true,
  },
  {
    key: 'nh.notice_appeal_of',
    label: 'Appeal of',
    shape: 'child',
    from: 'appeal',
    to: 'enforcement_case',
    targetsMove: true,
  },
]
