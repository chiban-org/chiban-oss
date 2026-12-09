import { AppError, ErrorIds } from '@/constants/errorIds'
import type {
  AreaKind,
  ClockRule,
  Lifecycle,
  PackRule,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import { XX_PACK } from './index'
import { XX_PERMIT_KEY } from './permitLifecycle'
import { xxPackWith } from './variants'

export const XX_CITY = 'xx.city'
export const XX_ETJ = 'xx.etj'
export const XX_UNINCORPORATED = 'xx.unincorporated'
export const XX_PLAT = 'xx.plat'
export const XX_ETJ_RELEASE = 'xx.etj_release'
export const XX_PLAT_DECISION = 'xx.plat.decision'
export const XX_RELEASE_DEADLINE = 'xx.etj.release_deadline'

const PLAT_ACT = { label: 'Vellmora Plat Act 3', url: 'https://laws.example/vellmora/plat-act' }
const RELEASE_ACT = {
  label: 'Vellmora Boundary Act 7',
  url: 'https://laws.example/vellmora/boundary-act',
}

const CLOCK = {
  kind: 'clock',
  version: 1,
  direction: 'after',
  waivable: false,
  overridePolicy: { policy: 'fixed' },
  extension: { allowed: false, note: 'The act provides no extension.' },
} as const

const PLAT_DECISION: ClockRule = {
  ...CLOCK,
  key: XX_PLAT_DECISION,
  label: 'Plat decision deadline',
  citation: PLAT_ACT,
  clockType: 'action_due',
  whose: 'board',
  startEvent: 'application_received',
  length: {
    unit: 'days',
    cases: [{ when: { fact: 'parcelArea', in: [XX_ETJ] }, value: 30 }],
    otherwise: 60,
  },
  consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
}

const RELEASE_DEADLINE: ClockRule = {
  ...CLOCK,
  key: XX_RELEASE_DEADLINE,
  label: 'Release petition deadline',
  citation: RELEASE_ACT,
  clockType: 'action_due',
  whose: 'official',
  startEvent: 'received',
  length: { unit: 'days', value: 45 },
  consequence: {
    kind: 'lifecycle_outcome',
    text: 'If the town does not act on the petition in time, the land is released by operation of law.',
  },
}

const RELEASE_LIFECYCLE: Lifecycle = {
  key: XX_ETJ_RELEASE,
  version: 1,
  caseKind: 'application',
  initial: 'petitioned',
  states: [
    { key: 'petitioned', label: 'Petitioned', category: 'open' },
    { key: 'released', label: 'Released', category: 'closed_approved', terminal: true },
    {
      key: 'released_by_law',
      label: 'Released by law',
      category: 'closed_approved',
      terminal: true,
    },
  ],
  transitions: [
    {
      key: 'grant',
      label: 'Grant the release',
      from: 'petitioned',
      to: 'released',
      action: { type: 'staff_action' },
      actors: ['official'],
      effects: [{ type: 'set_parcel_area', areaKind: XX_UNINCORPORATED }],
      citation: RELEASE_ACT,
    },
    {
      key: 'release_by_law',
      label: 'Released by law',
      from: 'petitioned',
      to: { released: 'released_by_law' },
      action: { type: 'staff_action', outcomes: ['released'] },
      actors: ['operation_of_law'],
      effects: [{ type: 'set_parcel_area', areaKind: XX_UNINCORPORATED }],
      operationOfLaw: {
        clock: XX_RELEASE_DEADLINE,
        trigger: 'on_elapse',
        select: [
          {
            when: [{ fact: 'clock', clock: XX_RELEASE_DEADLINE, status: 'elapsed' }],
            outcome: 'released',
          },
        ],
        effectiveOn: 'original_due',
      },
      citation: RELEASE_ACT,
    },
  ],
}

function classification(
  key: string,
  label: string,
  lifecycleKey: string,
  ruleKey: string,
): ProceedingClassification {
  const base = XX_PACK.manifest.classifications.find((c) => c.key === 'xx.trade_permit')
  if (base === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'xx.trade_permit is missing')
  return {
    ...base,
    key,
    label,
    lifecycleKey,
    mandatoryRuleKeys: [ruleKey],
    directIssueAllowed: false,
  }
}

const AREA_KINDS: AreaKind[] = [
  { key: XX_CITY, label: 'City', caseKinds: ['application', 'enforcement_case'] },
  {
    key: XX_ETJ,
    label: 'Extraterritorial jurisdiction',
    citation: PLAT_ACT,
    caseKinds: ['application'],
    classifications: [XX_PLAT, XX_ETJ_RELEASE],
  },
  {
    key: XX_UNINCORPORATED,
    label: 'Unincorporated',
    citation: RELEASE_ACT,
    caseKinds: ['town_case'],
  },
]

const RULES: PackRule[] = [...XX_PACK.manifest.rules, PLAT_DECISION, RELEASE_DEADLINE]

export const XX_AREAS: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    classifications: [
      ...XX_PACK.manifest.classifications,
      classification(XX_PLAT, 'Plat', XX_PERMIT_KEY, XX_PLAT_DECISION),
      classification(XX_ETJ_RELEASE, 'Release petition', XX_ETJ_RELEASE, XX_RELEASE_DEADLINE),
    ],
    lifecycles: [...(XX_PACK.manifest.lifecycles ?? []), RELEASE_LIFECYCLE],
    areaKinds: AREA_KINDS,
    defaultArea: XX_CITY,
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
