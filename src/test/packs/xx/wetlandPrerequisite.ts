import type {
  Lifecycle,
  LinkKind,
  OnlyWhen,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import { XX_PACK } from './index'
import { XX_PERMIT_LIFECYCLE } from './permitLifecycle'
import { xxPackWith } from './variants'

export const XX_WETLANDS_FOR = 'xx.wetlands_for'
export const XX_WETLANDS_PERMIT = 'xx.wetlands_permit'
export const XX_ZONING_PERMIT = 'xx.zoning_permit'
export const XX_ZONING_REVIEW_KEY = 'xx.zoning_review'

export const XX_WETLANDS_DECIDED: OnlyWhen = {
  fact: 'linked',
  link: XX_WETLANDS_FOR,
  quantifier: 'all',
  match: { direction: 'outgoing', inCategory: ['decided', 'closed_approved', 'closed_denied'] },
}

const WETLANDS_LINK: LinkKind = {
  key: XX_WETLANDS_FOR,
  label: 'Wetlands permit',
  shape: 'prerequisite',
  from: 'application',
  to: 'application',
}

const ZONING_REVIEW: Lifecycle = {
  ...XX_PERMIT_LIFECYCLE,
  key: XX_ZONING_REVIEW_KEY,
  transitions: XX_PERMIT_LIFECYCLE.transitions.map((t) =>
    t.key === 'decide' ? { ...t, when: XX_WETLANDS_DECIDED } : t,
  ),
}

function permitClassification(key: string, label: string, lifecycleKey: string) {
  const base = XX_PACK.manifest.classifications.find((c) => c.key === 'xx.trade_permit')
  if (base === undefined) throw new TypeError('xx.trade_permit is missing')
  const made: ProceedingClassification = { ...base, key, label, lifecycleKey }
  return made
}

export const XX_WETLAND_PREREQUISITE: StatePack = xxPackWith({
  manifest: {
    classifications: [
      ...XX_PACK.manifest.classifications,
      permitClassification(XX_WETLANDS_PERMIT, 'Inland wetlands permit', XX_PERMIT_LIFECYCLE.key),
      permitClassification(XX_ZONING_PERMIT, 'Zoning permit', XX_ZONING_REVIEW_KEY),
    ],
    lifecycles: [...(XX_PACK.manifest.lifecycles ?? []), ZONING_REVIEW],
    linkKinds: [WETLANDS_LINK],
  },
})
