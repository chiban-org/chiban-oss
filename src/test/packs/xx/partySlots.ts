import type {
  Lifecycle,
  LifecycleTransition,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import type { AuthoritySlot } from '@/features/packs/schema/slots'
import { XX_PACK } from './index'
import { XX_PERMIT_LIFECYCLE } from './permitLifecycle'
import { xxPackWith } from './variants'

export const XX_PRIVATE_REVIEW = 'xx.private_review'
export const XX_SPECIAL_MAGISTRATE = 'xx.special_magistrate'
export const XX_PROVIDER_PERMIT = 'xx.provider_permit'
export const XX_RELIEF_CLAIM = 'xx.relief_claim'

const SLOTS: AuthoritySlot[] = [
  {
    key: XX_PRIVATE_REVIEW,
    label: 'Private plan review',
    citation: { label: 'Fla. Stat. § 553.791; Tex. Loc. Gov’t Code ch. 247', url: null },
    boardTypes: [],
    boundBy: 'party_election',
    actorFor: 'third_party_reviewer',
  },
  {
    key: XX_SPECIAL_MAGISTRATE,
    label: 'Special magistrate',
    citation: { label: 'Fla. Stat. § 70.51', url: null },
    boardTypes: [],
    boundBy: 'agreement',
  },
]

function binding(key: string, label: string, slot: string, source: string): LifecycleTransition {
  return {
    key,
    label,
    from: 'under_review',
    action: { type: 'party_binding' },
    actors: ['official'],
    effects: [{ type: 'bind_slot', slot, source }],
  }
}

const PLAN_REVIEW: LifecycleTransition = {
  key: 'plan_review',
  label: 'Record the plan review',
  from: 'under_review',
  action: { type: 'staff_action' },
  actors: ['official', XX_PRIVATE_REVIEW],
}

const PROVIDER_PERMIT: Lifecycle = {
  ...XX_PERMIT_LIFECYCLE,
  key: XX_PROVIDER_PERMIT,
  transitions: [
    ...XX_PERMIT_LIFECYCLE.transitions,
    binding(
      'elect_provider',
      'Record the owner’s private provider',
      XX_PRIVATE_REVIEW,
      'party_election',
    ),
    binding(
      'replace_provider',
      'Record a replacement provider',
      XX_PRIVATE_REVIEW,
      'party_election',
    ),
    PLAN_REVIEW,
  ],
}

const RELIEF_CLAIM: Lifecycle = {
  ...XX_PERMIT_LIFECYCLE,
  key: XX_RELIEF_CLAIM,
  transitions: [
    ...XX_PERMIT_LIFECYCLE.transitions,
    binding(
      'choose_magistrate',
      'Record the agreed special magistrate',
      XX_SPECIAL_MAGISTRATE,
      'agreement',
    ),
  ],
}

function classification(key: string, label: string): ProceedingClassification {
  const base = XX_PACK.manifest.classifications.find((c) => c.key === 'xx.trade_permit')
  if (base === undefined) throw new TypeError('xx.trade_permit is missing')
  return { ...base, key, label, lifecycleKey: key }
}

export const XX_PARTY_SLOTS: StatePack = xxPackWith({
  manifest: {
    authoritySlots: SLOTS,
    classifications: [
      ...XX_PACK.manifest.classifications,
      classification(XX_PROVIDER_PERMIT, 'Permit with private plan review'),
      classification(XX_RELIEF_CLAIM, 'Relief claim'),
    ],
    lifecycles: [...(XX_PACK.manifest.lifecycles ?? []), PROVIDER_PERMIT, RELIEF_CLAIM],
  },
})
