import type { ScenarioRunOutCase, ScenarioType } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

const date = (iso: string): CivilDate => iso as CivilDate

export const KY_MA_TYPE: ScenarioType = {
  key: 'MA',
  source: { starterId: 'ky.starter.map_amendment' },
}

export const KY_MAP_AMENDMENT_PLAN = {
  typeKey: 'MA',
  receivedOn: date('2027-01-04'),
  values: {
    project_description: 'Rezone the lot from R-1 to B-2.',
    current_zone: 'R-1',
    requested_zone: 'B-2',
  },
  completedOn: date('2027-01-14'),
  crossStreets: 'Tanner Street and Old Mill Road',
  geographicDescription: 'The corner lot east of the Tanner Street mill pond',
  recipients: [{ name: 'Recipient 1', roles: ['abutter_owner'] }],
  determinations: [{ key: 'ky.adjoins_other_jurisdiction', answer: 'no' }],
  legislativeBody: {
    kind: 'legislative_body',
    name: 'Larkhaven City Council',
    shortName: 'City Council',
  },
  hearingOn: date('2027-03-15'),
  noticesProvedOn: date('2027-02-26'),
  condition: { code: 'C1', text: 'Screen the parking lot from Tanner Street.', precedent: false },
  transmittedOn: date('2027-03-22'),
  adopted: { label: 'council adopts the recommendation', votedOn: date('2027-05-20') },
  finalByLaw: {
    label: 'recommendation becomes final by operation of law',
    dailyRunOn: date('2027-06-15'),
  },
  forwarded: {
    label: 'forwarded without a recommendation and not acted on',
    forwardedOn: date('2027-03-16'),
    dailyRunOn: date('2027-06-17'),
  },
} as const

const RECOMMENDED: ScenarioRunOutCase = {
  label: 'map amendment legislative deadline',
  typeKey: 'MA',
  state: 'awaiting_legislative_body',
  event: 'ky.recommendation_made',
  startOn: date('2027-03-15'),
  determinations: [],
  decisionFacts: {},
}

export const KY_MA_RUN_OUT_CASES: ScenarioRunOutCase[] = [
  RECOMMENDED,
  {
    ...RECOMMENDED,
    label: 'map amendment review request window',
    localOptions: { map_amendment_regime: 'krs_100_2111' },
  },
  {
    label: 'map amendment court appeal window',
    typeKey: 'MA',
    state: 'adopted',
    event: 'final_action_taken',
    startOn: date('2027-05-20'),
    determinations: [],
    decisionFacts: { outcome: 'approved' },
  },
]
