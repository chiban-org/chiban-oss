import type { PackScenarios, ScenarioBoardCase } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

const dates = (...isos: string[]): CivilDate[] => isos as CivilDate[]
const date = (iso: string): CivilDate => iso as CivilDate

const VARIANCE_CASE: ScenarioBoardCase = {
  label: 'variance',
  typeKey: 'VAR',
  receivedOn: date('2027-03-25'),
  values: { classification: 'residential' },
  determinations: [],
  recipients: [
    { name: 'Recipient 1', roles: ['abutter_owner'] },
    { name: 'Recipient 2', roles: ['abutter_owner'] },
  ],
  acceptanceOn: null,
  hearing: { meetingOn: date('2027-04-15'), kind: 'public_hearing' },
}

export const XX_SCENARIOS: PackScenarios = {
  packId: 'xx',
  world: {
    buildingType: { classification: 'xx.building_permit', bindings: ['xx.bp.decision'] },
    boardClassificationKey: 'xx.board_variance',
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
    ),
    configs: [],
    townName: 'Town of Kestrel Hollow',
    boardNames: [
      {
        kind: 'land_board',
        name: 'Kestrel Hollow Land Use Board',
        shortName: 'Land Use Board',
      },
      { kind: 'review_panel', name: 'Kestrel Hollow Appeals Panel', shortName: 'Appeals Panel' },
    ],
  },
  types: [],
  intake: {
    typeKey: 'BP',
    values: { classification: 'residential' },
    startDates: dates('2027-03-02'),
  },
  notices: [VARIANCE_CASE],
  decisions: [
    {
      label: 'variance approved',
      board: VARIANCE_CASE,
      outcome: 'approved',
      significant: null,
      finalMunicipalApproval: false,
      filedOn: null,
    },
    {
      label: 'variance denied',
      board: VARIANCE_CASE,
      outcome: 'denied',
      significant: null,
      finalMunicipalApproval: false,
      filedOn: null,
    },
  ],
  permit: {
    typeKey: 'BP',
    values: { classification: 'residential' },
    receivedOn: date('2027-03-01'),
    decidedOn: date('2027-03-02'),
  },
  runOut: [
    {
      label: 'variance hearing notice',
      typeKey: 'VAR',
      state: 'submitted',
      event: 'acceptance_meeting_set',
      startOn: date('2027-04-15'),
      determinations: [],
      decisionFacts: {},
    },
  ],
  windowsShownBy: { decisions: [], permit: [] },
  enforcement: [
    {
      label: 'zoning order served',
      provisionKind: 'zoning_ordinance',
      procedure: { kind: 'order', judgment: false },
      planDates: dates('2027-03-02', '2027-03-16', '2027-03-17'),
    },
  ],
  records: {
    receivedOn: date('2026-10-30'),
    secondReceivedOn: date('2026-11-02'),
    respondedOn: date('2026-11-06'),
    statedDate: date('2026-11-30'),
  },
}
