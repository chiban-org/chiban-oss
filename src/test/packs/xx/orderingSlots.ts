import type {
  Lifecycle,
  LinkKind,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import type { OrderingSlot } from '@/features/packs/schema/slots'
import { XX_PACK } from './index'
import { XX_PERMIT_LIFECYCLE } from './permitLifecycle'
import { xxPackWith } from './variants'

export const XX_REVIEW_ORDER = 'xx.review_order'
export const XX_COMBINED_REVIEW = 'xx.combined_review'
export const XX_SITE_PLAN_REVIEW = 'xx.site_plan_review'
export const XX_CONDITIONAL_USE_REVIEW = 'xx.conditional_use_review'
export const XX_SITE_PLAN_LIFECYCLE = 'xx.combined_site_plan'
export const XX_CONDITIONAL_USE_LIFECYCLE = 'xx.combined_conditional_use'

export const XX_ORDERING_SLOT: OrderingSlot = {
  key: XX_REVIEW_ORDER,
  label: 'Combined review',
  citation: { label: '24 V.S.A. § 4462', url: null },
  reviewKinds: [
    { key: XX_SITE_PLAN_REVIEW, label: 'Site plan review', lifecycle: XX_SITE_PLAN_LIFECYCLE },
    {
      key: XX_CONDITIONAL_USE_REVIEW,
      label: 'Conditional use review',
      lifecycle: XX_CONDITIONAL_USE_LIFECYCLE,
    },
  ],
  linkKind: XX_COMBINED_REVIEW,
}

const COMBINED_LINK: LinkKind = {
  key: XX_COMBINED_REVIEW,
  label: 'Combined review',
  shape: 'prerequisite',
  from: 'application',
  to: 'application',
}

const SITE_PLAN: Lifecycle = { ...XX_PERMIT_LIFECYCLE, key: XX_SITE_PLAN_LIFECYCLE }

const CONDITIONAL_USE: Lifecycle = {
  ...XX_PERMIT_LIFECYCLE,
  key: XX_CONDITIONAL_USE_LIFECYCLE,
  transitions: XX_PERMIT_LIFECYCLE.transitions.map((t) =>
    t.key === 'decide' ? { ...t, when: { fact: 'ordered', slot: XX_REVIEW_ORDER } } : t,
  ),
}

function classification(key: string, label: string): ProceedingClassification {
  const base = XX_PACK.manifest.classifications.find((c) => c.key === 'xx.trade_permit')
  if (base === undefined) throw new TypeError('xx.trade_permit is missing')
  return { ...base, key, label, lifecycleKey: key }
}

export const XX_ORDERING_SLOTS: StatePack = xxPackWith({
  manifest: {
    classifications: [
      ...XX_PACK.manifest.classifications,
      classification(XX_SITE_PLAN_LIFECYCLE, 'Site plan review'),
      classification(XX_CONDITIONAL_USE_LIFECYCLE, 'Conditional use review'),
    ],
    lifecycles: [...(XX_PACK.manifest.lifecycles ?? []), SITE_PLAN, CONDITIONAL_USE],
    linkKinds: [COMBINED_LINK],
    orderingSlots: [XX_ORDERING_SLOT],
  },
})
