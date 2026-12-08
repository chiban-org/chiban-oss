import { AppError, ErrorIds } from '@/constants/errorIds'
import type {
  Lifecycle,
  LifecycleTransition,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import { XX_AREAS, XX_ETJ } from '../areas'
import { xxPackWith } from '../variants'

export const XX_DOWN_ZONING = 'xx.down_zoning'

const ACT = 'https://laws.example/vellmora/permit-act'
const cite = (section: string) => ({ label: `Vellmora Permit Act ${section}`, url: ACT })

const MOVES: LifecycleTransition[] = [
  {
    key: 'take_up',
    label: 'Take up',
    from: 'submitted',
    to: 'under_review',
    action: { type: 'staff_action' },
    actors: ['official'],
  },
  {
    key: 'record_consent',
    label: 'Record an owner consent',
    from: 'under_review',
    action: { type: 'owner_consent' },
    actors: ['official'],
    citation: cite('44'),
  },
  {
    key: 'elect_area',
    label: 'Record the area election',
    from: 'under_review',
    action: { type: 'area_election' },
    actors: ['official'],
    citation: cite('45'),
  },
  {
    key: 'adopt',
    label: 'Adopt the down-zoning',
    from: 'under_review',
    to: 'adopted',
    action: { type: 'staff_action' },
    actors: ['official'],
    when: { fact: 'ownerConsent', quantifier: 'all' },
    citation: cite('44'),
  },
  {
    key: 'review_as_etj',
    label: 'Review under the extraterritorial rules',
    from: 'under_review',
    action: { type: 'staff_action' },
    actors: ['official'],
    when: { fact: 'parcelArea', in: [XX_ETJ] },
    citation: cite('45'),
  },
  {
    key: 'withdraw',
    label: 'Withdraw',
    from: ['submitted', 'under_review'],
    to: 'withdrawn',
    action: { type: 'staff_action' },
    actors: ['official'],
    purpose: 'withdraw',
  },
]

const DOWN_ZONING_LIFECYCLE: Lifecycle = {
  key: XX_DOWN_ZONING,
  version: 1,
  caseKind: 'application',
  initial: 'submitted',
  states: [
    { key: 'submitted', label: 'Submitted', category: 'intake' },
    { key: 'under_review', label: 'Under review', category: 'open' },
    { key: 'adopted', label: 'Adopted', category: 'closed_approved', terminal: true },
    { key: 'withdrawn', label: 'Withdrawn', category: 'closed_other', terminal: true },
  ],
  transitions: MOVES,
}

function downZoning(): ProceedingClassification {
  const base = XX_AREAS.manifest.classifications.find((c) => c.key === 'xx.trade_permit')
  if (base === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'xx.trade_permit is missing')
  return {
    ...base,
    key: XX_DOWN_ZONING,
    label: 'Down-zoning',
    lifecycleKey: XX_DOWN_ZONING,
    mandatoryRuleKeys: [],
    directIssueAllowed: false,
  }
}

const BASE = XX_AREAS.manifest

export const XX_DOWN_ZONING_PACK: StatePack = xxPackWith({
  manifest: {
    ...BASE,
    classifications: [...BASE.classifications, downZoning()],
    lifecycles: [...(BASE.lifecycles ?? []), DOWN_ZONING_LIFECYCLE],
  },
  pack: { ruleAreas: XX_AREAS.ruleAreas },
})
