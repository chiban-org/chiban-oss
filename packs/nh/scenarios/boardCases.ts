import type {
  ScenarioBoardCase,
  ScenarioDecisionCase,
  ScenarioValues,
} from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

const date = (iso: string): CivilDate => iso as CivilDate

const VARIANCE_VALUES: ScenarioValues = {
  project_description: 'Add a second-storey porch to the existing house at Alder Pond.',
  applicant_name: 'Recipient 0',
  applicant_mailing_address: '0 Heron Lane, Alder Pond NH 03999',
  is_owner: 'yes',
  ordinance_section: 'Article 4, Section 2',
  relief_requested: 'Relief from the side setback of 15 feet.',
  criterion_public_interest: 'The porch is not contrary to the public interest.',
  criterion_spirit_of_ordinance: 'The spirit of the ordinance is observed.',
  criterion_substantial_justice: 'Substantial justice is done.',
  criterion_surrounding_values: 'Surrounding property values are not diminished.',
  criterion_hardship: 'The narrow lot is a hardship.',
}

const SITE_PLAN_VALUES: ScenarioValues = {
  project_description: 'Build a boat storage building near the Alder Pond shore.',
  applicant_name: 'Recipient 0',
  applicant_mailing_address: '0 Heron Lane, Alder Pond NH 03999',
  is_owner: 'yes',
  gross_floor_area_sq_ft: 4200,
  parking_spaces: 12,
  near_water: true,
}

const abutter = (index: number) => ({
  name: `Recipient ${index}`,
  roles: ['abutter_owner'] as const,
})

export const NH_VARIANCE_REGIONAL_CASE: ScenarioBoardCase = {
  label: 'variance with regional impact',
  typeKey: 'VAR',
  receivedOn: date('2027-03-25'),
  values: VARIANCE_VALUES,
  determinations: [{ key: 'nh.regional_impact', answer: 'yes', supplierKey: null }],
  recipients: [
    abutter(1),
    abutter(2),
    { name: 'Recipient 3', roles: ['regional_planning_commission'] },
    { name: 'Recipient 4', roles: ['affected_municipality'] },
  ],
  acceptanceOn: null,
  hearing: { meetingOn: date('2027-04-15'), kind: 'public_hearing' },
}

export const NH_SITE_PLAN_WATER_CASE: ScenarioBoardCase = {
  label: 'site plan near water with regional impact',
  typeKey: 'SPR',
  receivedOn: date('2027-03-15'),
  values: SITE_PLAN_VALUES,
  determinations: [
    { key: 'nh.regional_impact', answer: 'yes', supplierKey: null },
    { key: 'nh.des_proximity', answer: 'within_500ft', supplierKey: null },
  ],
  recipients: [
    abutter(1),
    { name: 'Recipient 2', roles: ['nh_des'] },
    { name: 'Recipient 3', roles: ['regional_planning_commission'] },
    { name: 'Recipient 4', roles: ['affected_municipality'] },
  ],
  acceptanceOn: null,
  hearing: { meetingOn: date('2027-04-14'), kind: 'submission_and_hearing' },
}

export const NH_NOTICE_CASES: readonly ScenarioBoardCase[] = [
  NH_VARIANCE_REGIONAL_CASE,
  NH_SITE_PLAN_WATER_CASE,
]

const VARIANCE_DECISION_BOARD: ScenarioBoardCase = {
  label: 'variance',
  typeKey: 'VAR',
  receivedOn: date('2027-03-25'),
  values: VARIANCE_VALUES,
  determinations: [{ key: 'nh.regional_impact', answer: 'no', supplierKey: null }],
  recipients: [abutter(1), abutter(2)],
  acceptanceOn: null,
  hearing: { meetingOn: date('2027-04-15'), kind: 'public_hearing' },
}

export const NH_DECISION_CASES: readonly ScenarioDecisionCase[] = [
  {
    label: 'variance approved',
    board: VARIANCE_DECISION_BOARD,
    outcome: 'approved',
    significant: null,
    finalMunicipalApproval: false,
    filedOn: null,
  },
  {
    label: 'variance denied',
    board: VARIANCE_DECISION_BOARD,
    outcome: 'denied',
    significant: null,
    finalMunicipalApproval: false,
    filedOn: null,
  },
]
