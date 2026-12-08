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

export const XX_RELIES_ON_REVIEW = 'xx.relies_on_review'

const LINKED_REVIEW_HOLDS: FactCondition = {
  fact: 'linked',
  link: XX_RELIES_ON_REVIEW,
  quantifier: 'any',
  match: { direction: 'outgoing', qualifies: PROVIDER_CREDENTIAL_VALID },
}

const LINKED_HISTORY_HOLDS: FactCondition = {
  fact: 'linked',
  link: XX_RELIES_ON_REVIEW,
  quantifier: 'any',
  match: { direction: 'outgoing', qualifies: THREE_REVIEWS_THIS_YEAR },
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
    key: 'rely_on_linked_review',
    label: 'Rely on the linked review',
    from: 'under_review',
    action: STAFF,
    actors: ['official'],
    when: LINKED_REVIEW_HOLDS,
    citation: PERMIT_ACT_42,
  },
  {
    key: 'audit_linked_provider',
    label: 'Audit the linked provider',
    from: 'under_review',
    action: STAFF,
    actors: ['official'],
    when: LINKED_HISTORY_HOLDS,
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
    linkKinds: [
      ...(base.linkKinds ?? []),
      {
        key: XX_RELIES_ON_REVIEW,
        label: 'Relies on a review',
        from: 'application',
        to: 'application',
      },
    ],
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
