import type { PackScenarios, ScenarioBoardCase } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { KY_MA_RUN_OUT_CASES, KY_MA_TYPE } from './mapAmendmentCases'

const dates = (...isos: string[]): CivilDate[] => isos as CivilDate[]
const date = (iso: string): CivilDate => iso as CivilDate

const APPEAL_PUBLICATION_CASE: ScenarioBoardCase = {
  label: 'administrative appeal publication',
  typeKey: 'VAR',
  receivedOn: date('2027-01-25'),
  values: { classification: 'nonresidential' },
  determinations: [],
  recipients: [{ name: 'Recipient 1', roles: ['applicant'] }],
  acceptanceOn: null,
  hearing: { meetingOn: date('2027-02-19'), kind: 'public_hearing' },
}

const APPEAL_DECISION_CASE: ScenarioBoardCase = {
  ...APPEAL_PUBLICATION_CASE,
  label: 'administrative appeal decision',
  receivedOn: date('2027-03-24'),
  hearing: { meetingOn: date('2027-04-14'), kind: 'public_hearing' },
}

export const KY_SCENARIOS: PackScenarios = {
  packId: 'ky',
  world: {
    buildingType: { classification: 'ky.bp_commercial', bindings: [] },
    boardClassificationKey: 'ky.boa_admin_appeal',
    meetingDates: dates(
      '2027-03-10',
      '2027-03-24',
      '2027-03-25',
      '2027-04-14',
      '2027-04-15',
      '2027-04-28',
      '2027-05-12',
      '2027-05-26',
      '2027-07-14',
      '2027-02-19',
    ),
    configs: [],
    townName: 'City of Larkhaven',
    boardNames: [
      {
        kind: 'planning_commission',
        name: 'Larkhaven Planning Commission',
        shortName: 'Planning Commission',
      },
      {
        kind: 'board_of_adjustment',
        name: 'Larkhaven Board of Adjustment',
        shortName: 'Board of Adjustment',
      },
    ],
  },
  types: [KY_MA_TYPE],
  intake: {
    typeKey: 'BP',
    values: { classification: 'nonresidential' },
    startDates: dates('2027-03-02'),
  },
  notices: [APPEAL_PUBLICATION_CASE],
  decisions: [
    {
      label: 'administrative appeal granted',
      board: APPEAL_DECISION_CASE,
      outcome: 'approved',
      significant: null,
      finalMunicipalApproval: false,
      filedOn: null,
    },
    {
      label: 'administrative appeal denied',
      board: APPEAL_DECISION_CASE,
      outcome: 'denied',
      significant: null,
      finalMunicipalApproval: false,
      filedOn: null,
    },
  ],
  permit: {
    typeKey: 'BP',
    values: { classification: 'nonresidential' },
    receivedOn: date('2027-03-01'),
    decidedOn: date('2027-03-02'),
  },
  runOut: [
    {
      label: 'administrative appeal publication lead',
      typeKey: 'VAR',
      state: 'submitted',
      event: 'acceptance_meeting_set',
      startOn: date('2027-02-19'),
      determinations: [],
      decisionFacts: {},
    },
    {
      label: 'appeal of an administrative decision to the board',
      typeKey: 'VAR',
      state: 'decided',
      event: 'administrative_decision',
      startOn: date('2027-02-05'),
      determinations: [],
      decisionFacts: {},
    },
    {
      label: 'Board of Adjustment vote',
      typeKey: 'VAR',
      state: 'decided',
      event: 'board_vote',
      startOn: date('2027-04-14'),
      determinations: [],
      decisionFacts: { outcome: 'approved' },
    },
    ...KY_MA_RUN_OUT_CASES,
  ],
  windowsShownBy: { decisions: [], permit: [] },
  enforcement: [
    {
      label: 'citation upheld at hearing',
      provisionKind: 'other_local_ordinance',
      procedure: { kind: 'citation', branch: 'hearing_upheld' },
      planDates: dates('2027-03-05', '2027-03-30', '2027-04-30'),
    },
  ],
  records: {
    receivedOn: date('2026-10-30'),
    secondReceivedOn: date('2026-11-06'),
    respondedOn: date('2026-11-06'),
    statedDate: date('2026-11-30'),
    inspection: { place: 'City Hall, records room', time: '9:00 a.m. to 4:00 p.m.' },
  },
}
