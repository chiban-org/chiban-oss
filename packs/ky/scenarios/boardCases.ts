import type {
  ScenarioBoardCase,
  ScenarioDecisionCase,
  ScenarioValues,
} from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

const date = (iso: string): CivilDate => iso as CivilDate

const SHARED_VALUES: ScenarioValues = {
  applicant_name: 'Recipient 0',
  applicant_mailing_address: '12 Tanner Street, Larkhaven, KY 40000',
  is_owner: 'yes',
}

const VARIANCE_VALUES: ScenarioValues = {
  ...SHARED_VALUES,
  project_description: 'Build a garage closer to the side lot line than the regulation allows.',
  zoning_section: 'Section 4.2, side yard',
  relief_requested: 'Relief from the 10 foot side yard to 5 feet.',
  hardship: 'The lot is 40 feet wide and the existing house leaves no other place for a garage.',
}

const CONDITIONAL_USE_VALUES: ScenarioValues = {
  ...SHARED_VALUES,
  project_description: 'Operate a child care center in a house on Tanner Street.',
  conditional_use: 'Child care center',
  zoning_section: 'Section 5.1, conditional uses in the R-1 district',
}

const touchingOwner = (index: number) => ({
  name: `Recipient ${index}`,
  roles: ['abutter_owner'] as const,
})

const ADMINISTRATIVE_OFFICIAL = {
  name: 'Administrative official',
  roles: ['administrative_official'],
}

export const KY_CONDITIONAL_USE_CASE: ScenarioBoardCase = {
  label: 'conditional use within a residential district',
  typeKey: 'CU',
  receivedOn: date('2027-01-26'),
  values: CONDITIONAL_USE_VALUES,
  determinations: [
    { key: 'ky.residential_district', answer: 'within_or_abutting', supplierKey: null },
    { key: 'ky.adjoins_other_jurisdiction', answer: 'no', supplierKey: null },
  ],
  recipients: [
    { name: 'Recipient 1', roles: ['applicant'] },
    ADMINISTRATIVE_OFFICIAL,
    touchingOwner(2),
    touchingOwner(3),
  ],
  acceptanceOn: null,
  hearing: { meetingOn: date('2027-02-19'), kind: 'public_hearing' },
}

export const KY_VARIANCE_CASE: ScenarioBoardCase = {
  label: 'variance',
  typeKey: 'VAR',
  receivedOn: date('2027-02-09'),
  values: VARIANCE_VALUES,
  determinations: [],
  recipients: [{ name: 'Recipient 1', roles: ['applicant'] }],
  acceptanceOn: null,
  hearing: { meetingOn: date('2027-03-09'), kind: 'public_hearing' },
}

const VARIANCE_DECIDED: ScenarioBoardCase = {
  ...KY_VARIANCE_CASE,
  label: 'variance decided',
  receivedOn: date('2027-05-05'),
  hearing: { meetingOn: date('2027-06-04'), kind: 'public_hearing' },
}

const CONDITIONAL_USE_DECIDED: ScenarioBoardCase = {
  ...KY_CONDITIONAL_USE_CASE,
  label: 'conditional use decided',
  receivedOn: date('2027-04-13'),
  hearing: { meetingOn: date('2027-05-11'), kind: 'public_hearing' },
}

export const KY_NOTICE_CASES: readonly ScenarioBoardCase[] = [
  KY_CONDITIONAL_USE_CASE,
  KY_VARIANCE_CASE,
]

export const KY_DECISION_CASES: readonly ScenarioDecisionCase[] = [
  {
    label: 'variance approved',
    board: VARIANCE_DECIDED,
    outcome: 'approved',
    significant: null,
    finalMunicipalApproval: false,
    filedOn: null,
    noticeProvedOn: date('2027-05-20'),
  },
  {
    label: 'conditional use denied',
    board: CONDITIONAL_USE_DECIDED,
    outcome: 'denied',
    significant: null,
    finalMunicipalApproval: false,
    filedOn: null,
    noticeProvedOn: date('2027-04-27'),
  },
]
