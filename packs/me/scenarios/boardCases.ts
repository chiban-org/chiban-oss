import type {
  ScenarioBoardCase,
  ScenarioDecisionCase,
  ScenarioValues,
} from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

const date = (iso: string): CivilDate => iso as CivilDate

const VARIANCE_VALUES: ScenarioValues = {
  project_description: 'Add a deck to the existing house on Osprey Lane.',
  applicant_name: 'Recipient 0',
  applicant_mailing_address: '12 Osprey Lane, Fernhollow, ME 04000',
  is_owner: 'yes',
  ordinance_section: 'Article 5, Section 3',
  relief_requested: 'Relief from the rear setback of 20 feet.',
  variance_type: 'dimensional',
}

const SUBDIVISION_VALUES: ScenarioValues = {
  project_description: 'Divide the Osprey Lane parcel into four lots.',
  applicant_name: 'Recipient 0',
  applicant_mailing_address: '12 Osprey Lane, Fernhollow, ME 04000',
  is_owner: 'yes',
  lot_count: 4,
  dwelling_unit_count: 4,
  total_acreage: 18.5,
}

const abutter = (index: number) => ({
  name: `Recipient ${index}`,
  roles: ['abutter_owner'] as const,
})

export const ME_SUBDIVISION_SOURCE_WATER_CASE: ScenarioBoardCase = {
  label: 'subdivision in a source water area',
  typeKey: 'SUB',
  receivedOn: date('2027-03-02'),
  values: SUBDIVISION_VALUES,
  determinations: [{ key: 'me.source_water', answer: 'within', supplierKey: 'fernhollow_water' }],
  recipients: [
    { name: 'Recipient 1', roles: ['municipal_clerk'] },
    { name: 'Recipient 2', roles: ['municipal_reviewing_authority'] },
    { name: 'Recipient 3', roles: ['applicant'] },
    { name: 'Recipient 4', roles: ['water_supplier'] },
  ],
  acceptanceOn: date('2027-03-24'),
  hearing: { meetingOn: date('2027-04-14'), kind: 'public_hearing' },
}

export const ME_VARIANCE_CASE: ScenarioBoardCase = {
  label: 'board of appeals variance',
  typeKey: 'VAR',
  receivedOn: date('2027-03-25'),
  values: VARIANCE_VALUES,
  determinations: [],
  recipients: [abutter(1), abutter(2)],
  acceptanceOn: null,
  hearing: { meetingOn: date('2027-04-15'), kind: 'public_hearing' },
}

export const ME_NOTICE_CASES: readonly ScenarioBoardCase[] = [
  ME_SUBDIVISION_SOURCE_WATER_CASE,
  ME_VARIANCE_CASE,
]

export const ME_DECISION_CASES: readonly ScenarioDecisionCase[] = [
  {
    label: 'variance approved as last approval',
    board: ME_VARIANCE_CASE,
    outcome: 'approved',
    significant: null,
    finalMunicipalApproval: true,
    filedOn: null,
  },
  {
    label: 'variance denied',
    board: ME_VARIANCE_CASE,
    outcome: 'denied',
    significant: null,
    finalMunicipalApproval: false,
    filedOn: null,
  },
  {
    label: 'subdivision approved, significant, last approval',
    board: ME_SUBDIVISION_SOURCE_WATER_CASE,
    outcome: 'approved',
    significant: true,
    finalMunicipalApproval: true,
    filedOn: null,
  },
  {
    label: 'subdivision denied, significant, filed 2027-04-20',
    board: ME_SUBDIVISION_SOURCE_WATER_CASE,
    outcome: 'denied',
    significant: true,
    finalMunicipalApproval: false,
    filedOn: date('2027-04-20'),
  },
]
