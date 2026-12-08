import type {
  FactCondition,
  Lifecycle,
  LifecycleTransition,
  StatePack,
} from '@/features/packs/schema'
import { XX_PACK } from '../index'
import { XX_PERMIT_KEY } from '../permitLifecycle'
import { xxPackWith } from '../variants'

export const XX_PRIVATE_PROVIDER = 'xx.private_provider'
export const XX_PROVIDER_ROLE = 'xx.reviewing_provider'

const PERMIT_ACT_42 = {
  label: 'Vellmora Permit Act 42',
  url: 'https://laws.example/vellmora/permit-act',
}

export const PROVIDER_IN_GOOD_STANDING: FactCondition = {
  fact: 'registeredParty',
  role: XX_PROVIDER_ROLE,
  status: ['active'],
  credentialValid: true,
}

export const PROVIDER_CREDENTIAL_VALID: FactCondition = {
  fact: 'registeredParty',
  role: XX_PROVIDER_ROLE,
  status: ['active', 'suspended'],
  credentialValid: true,
}

export const THREE_REVIEWS_THIS_YEAR: FactCondition = {
  fact: 'history',
  match: 'registered_party',
  role: XX_PROVIDER_ROLE,
  kinds: ['application'],
  within: { calendarYear: true },
  count: { gte: 3, lte: 3 },
}

const STAFF = { type: 'staff_action' } as const

const ADDED: LifecycleTransition[] = [
  {
    key: 'accept_private_review',
    label: 'Accept the private provider review',
    from: 'under_review',
    action: STAFF,
    actors: ['official'],
    when: PROVIDER_IN_GOOD_STANDING,
    citation: PERMIT_ACT_42,
  },
  {
    key: 'check_provider_credential',
    label: 'check_provider_credential',
    from: 'under_review',
    action: STAFF,
    actors: ['official'],
    when: PROVIDER_CREDENTIAL_VALID,
    citation: PERMIT_ACT_42,
  },
  {
    key: 'audit_provider',
    label: 'Audit the provider',
    from: 'under_review',
    action: STAFF,
    actors: ['official'],
    when: THREE_REVIEWS_THIS_YEAR,
    citation: PERMIT_ACT_42,
  },
]

const base = XX_PACK.manifest

function withAdded(l: Lifecycle): Lifecycle {
  return l.key === XX_PERMIT_KEY ? { ...l, transitions: [...l.transitions, ...ADDED] } : l
}

export const XX_PARTIES_PACK: StatePack = xxPackWith({
  manifest: {
    lifecycles: (base.lifecycles ?? []).map(withAdded),
    partyKinds: [
      {
        key: XX_PRIVATE_PROVIDER,
        label: 'Private provider',
        credentialLabel: 'Licence number',
        citation: PERMIT_ACT_42,
      },
    ],
  },
})
