import { type RouteParent, selectRoute } from '@/features/appeals/routes'
import type { AppealRoute } from '@/features/packs/schema'
import { FactConditionSchema } from '@/features/packs/schema/factConditions'
import { XX_ROUTE } from '@/test/packs/xx/phaseFourFields'
import { type FieldProbe, probe } from '../probe'

const CLASS_ROUTE: AppealRoute = {
  ...XX_ROUTE,
  from: { node: 'administrative_decision' },
  when: { decisionClass: ['quasi_judicial'], label: 'a quasi-judicial decision' },
}

const NODE_PARENT: RouteParent = {
  node: 'administrative_decision',
  moveKey: null,
  classification: null,
}

const QUASI_JUDICIAL = {
  outcome: null,
  linkedComponent: false,
  finalReviewBoard: null,
  significant: null,
  decisionClass: 'quasi_judicial' as const,
}

const PARTICIPATED_SITES = [
  'clock.cancelledBy.onlyWhen',
  'clock.length.cases.when',
  'clock.onlyWhen',
  'gate.condition',
  'hold_kind.requires',
  'link_kind.delivers.to.qualifies',
  'link_kind.holdsReach.to.qualifies',
  'disclosure.disclosable',
]

function participatedWhoProbe(): FieldProbe {
  return probe<Record<string, unknown>>({
    base: () => ({ fact: 'participated', who: 'appellant', in: 'parent' }),
    mutate: (c) => ({ ...c, who: 'applicant' }),
    observe: (c) => FactConditionSchema.safeParse(c).success,
  })
}

export function probes(): Record<string, FieldProbe> {
  return {
    ...Object.fromEntries(
      PARTICIPATED_SITES.map((site) => [`${site}.who`, participatedWhoProbe()]),
    ),
    'appeal_route.when.decisionClass': probe<AppealRoute>({
      base: () => CLASS_ROUTE,
      mutate: (r) => ({
        ...r,
        when: { decisionClass: ['legislative'], label: 'a legislative decision' },
      }),
      observe: (r) => selectRoute({ appealRoutes: [r] }, NODE_PARENT, QUASI_JUDICIAL).ok,
    }),
  }
}

export const KIND_SCHEMAS = {}
export const FIELDS_WITHOUT_CONSUMER: readonly string[] = []
export const FIELDS_WITHOUT_A_SYNCHRONOUS_READER: readonly string[] = []
