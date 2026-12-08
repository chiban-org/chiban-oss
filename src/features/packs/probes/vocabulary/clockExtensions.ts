import { consentProblem, revivable } from '@/features/lifecycle/clocks/extensionConsent'
import {
  extendedDue,
  extensionDetailOf,
  extensionKindOf,
  extensionProblem,
  extensionReason,
} from '@/features/lifecycle/clocks/extensionKinds'
import { poolMembers, poolRemaining } from '@/features/lifecycle/clocks/extensionPools'
import {
  type ExtensionKind,
  type ExtensionPool,
  ExtensionPoolSchema,
} from '@/features/packs/schema/vocabulary/clockExtensions'
import { XX_COUNTING } from '@/test/packs/xx/calendar'
import { XX_CALENDAR } from '@/test/packs/xx/permitReview'
import type { CivilDate } from '@/types/civilDate'
import { type FieldProbe, probe } from '../probe'

const KIND: ExtensionKind = {
  key: 'probe_kind',
  label: 'Probe extension',
  actors: ['land_board'],
  unit: 'days',
  cap: { count: 2, totalDays: 10, perExtensionDays: 10 },
  citation: { label: 'Vellmora Permit Act 15', url: 'https://laws.example/vellmora/permit-act' },
}

const XX_DAYS = { counting: XX_COUNTING, holidays: XX_CALENDAR.current }

function kindProbe(
  mutate: (kind: ExtensionKind) => ExtensionKind,
  observe: (kind: ExtensionKind) => unknown,
): FieldProbe {
  return probe<ExtensionKind>({ base: () => KIND, mutate, observe })
}

const asked = (prior: number[], days: number) => (kind: ExtensionKind) =>
  extensionProblem(
    kind,
    prior.map((d) => ({ kind: KIND.key, days: d })),
    { days, actor: 'land_board' },
  )

function kindProbes(): Record<string, FieldProbe> {
  return {
    'clock.extensionKinds.key': kindProbe(
      (k) => ({ ...k, key: 'renamed' }),
      (k) => extensionKindOf({ extensionKinds: [k] }, KIND.key) !== null,
    ),
    'clock.extensionKinds.label': kindProbe((k) => ({ ...k, label: 'Renamed' }), extensionReason),
    'clock.extensionKinds.actors': kindProbe(
      (k) => ({ ...k, actors: ['applicant'] }),
      asked([], 5),
    ),
    'clock.extensionKinds.unit': kindProbe(
      (k) => ({ ...k, unit: 'business_days' }),
      (k) => extendedDue('2027-03-17' as CivilDate, 10, k.unit, XX_DAYS),
    ),
    'clock.extensionKinds.cap.count': kindProbe(
      (k) => ({ ...k, cap: { ...k.cap, count: 1 } }),
      asked([1], 1),
    ),
    'clock.extensionKinds.cap.totalDays': kindProbe(
      (k) => ({ ...k, cap: { ...k.cap, totalDays: 9 } }),
      asked([5], 5),
    ),
    'clock.extensionKinds.cap.perExtensionDays': kindProbe(
      (k) => ({ ...k, cap: { ...k.cap, perExtensionDays: 9 } }),
      asked([], 10),
    ),
    'clock.extensionKinds.consents.parties': probe<ExtensionKind>({
      base: () => ({ ...KIND, consents: { parties: ['applicant'] } }),
      mutate: (k) => ({ ...k, consents: { parties: ['applicant', 'other_local_government'] } }),
      observe: (k) => consentProblem(k, { consent_document_applicant: 'doc' }),
    }),
    'clock.extensionKinds.revives.withinDays': probe<ExtensionKind>({
      base: () => ({ ...KIND, revives: { withinDays: 30 } }),
      mutate: (k) => ({ ...k, revives: { withinDays: 10 } }),
      observe: (k) => revivable(k, '2027-03-01' as CivilDate, '2027-03-20' as CivilDate),
    }),
    'clock.extensionKinds.switchesOffConsequence': kindProbe(
      (k) => ({ ...k, switchesOffConsequence: true }),
      extensionDetailOf,
    ),
  }
}

const POOL: ExtensionPool = {
  key: 'xx.probe_pool',
  label: 'Probe pool',
  capDays: 65,
  citation: KIND.citation,
}

const MEMBER = { kind: 'clock', key: 'xx.probe_member', extensionPool: POOL.key }

function poolProbe(
  mutate: (pool: ExtensionPool) => ExtensionPool,
  observe: (pool: ExtensionPool) => unknown,
): FieldProbe {
  return probe<ExtensionPool>({ base: () => POOL, mutate, observe })
}

function poolProbes(): Record<string, FieldProbe> {
  return {
    'clock.extensionPool': probe({
      base: () => MEMBER,
      mutate: (rule) => ({ ...rule, extensionPool: 'xx.other_pool' }),
      observe: (rule) => poolMembers([rule], POOL.key).size,
    }),
    'extension_pool.key': poolProbe(
      (p) => ({ ...p, key: 'xx.renamed_pool' }),
      (p) => poolMembers([MEMBER], p.key).size,
    ),
    'extension_pool.capDays': poolProbe(
      (p) => ({ ...p, capDays: 30 }),
      (p) => poolRemaining(p, [], poolMembers([MEMBER], p.key)),
    ),
  }
}

export function probes(): Record<string, FieldProbe> {
  return { ...kindProbes(), ...poolProbes() }
}

export const KIND_SCHEMAS = { extension_pool: ExtensionPoolSchema }
export const FIELDS_WITHOUT_CONSUMER: readonly string[] = [
  'clock.extensionKinds.citation.label',
  'clock.extensionKinds.citation.url',
  'extension_pool.label',
  'extension_pool.citation.label',
  'extension_pool.citation.url',
]
export const FIELDS_WITHOUT_A_SYNCHRONOUS_READER: readonly string[] = []
