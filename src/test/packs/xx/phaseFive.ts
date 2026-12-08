import type { Lifecycle, LinkKind } from '@/features/packs/schema'
import { XX_ENFORCEMENT_LIFECYCLES } from './enforcementLifecycle'
import { XX_INSPECTION_LIFECYCLES } from './inspectionLifecycle'
import { XX_ORDER_LIFECYCLES } from './orderLifecycle'
import { XX_RECORDS_LIFECYCLES } from './recordsLifecycle'

export const XX_PHASE_FIVE_LIFECYCLES: Lifecycle[] = [
  ...XX_ENFORCEMENT_LIFECYCLES,
  ...XX_ORDER_LIFECYCLES,
  ...XX_INSPECTION_LIFECYCLES,
  ...XX_RECORDS_LIFECYCLES,
]

export const XX_PHASE_FIVE_LINK_KINDS: LinkKind[] = [
  {
    key: 'xx.order_of',
    label: 'Order of',
    shape: 'child',
    from: 'enforcement_order',
    to: 'enforcement_case',
  },
  {
    key: 'xx.inspection_of',
    label: 'Inspection of',
    shape: 'child',
    from: 'inspection',
    to: 'application',
  },
  {
    key: 'xx.order_appeal_of',
    label: 'Appeal of',
    shape: 'child',
    from: 'appeal',
    to: 'enforcement_order',
    targetsMove: true,
    mayReopen: true,
  },
  {
    key: 'xx.notice_appeal_of',
    label: 'Appeal of',
    shape: 'child',
    from: 'appeal',
    to: 'enforcement_case',
    targetsMove: true,
  },
]

export function withPhaseFiveLinks(kinds: readonly LinkKind[]): LinkKind[] {
  const keys = new Set(kinds.map((k) => k.key))
  return [...kinds, ...XX_PHASE_FIVE_LINK_KINDS.filter((k) => !keys.has(k.key))]
}
