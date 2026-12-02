import type { PackScenarios } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { NH_DECISION_CASES, NH_NOTICE_CASES } from './boardCases'
import { NH_RUN_OUT_CASES } from './runOutCases'

const dates = (...isos: string[]): CivilDate[] => isos as CivilDate[]
const date = (iso: string): CivilDate => iso as CivilDate

const ALDER_POND_CONTACTS = {
  key: 'default',
  commission: {
    name: 'Alder Valley Regional Planning Commission',
    mailingAddress: '18 Commission Way, Alder Valley NH 03999',
  },
  municipalities: [
    {
      key: 'pine_river',
      name: 'Town of Pine River',
      mailingAddress: '4 Town Hall Road, Pine River NH 03000',
    },
    {
      key: 'dunmore',
      name: 'Town of Dunmore',
      mailingAddress: '9 Common Street, Dunmore NH 03001',
    },
  ],
  agencies: {
    nh_des: {
      name: 'NH Department of Environmental Services',
      mailingAddress: '1 Example Way, Concord NH 03301',
    },
  },
}

export const NH_SCENARIOS: PackScenarios = {
  packId: 'nh',
  world: {
    buildingType: {
      classification: 'nh.building_permit',
      bindings: [
        'nh.bp.decision',
        'nh.bp.code_edition',
        'nh.bp.code_edition_recorded',
        'nh.bp.regional_impact',
        'nh.bp.regional_impact_comment',
        'nh.appeal.suspension',
        'town.bp.validity',
        'town.bp.expiration',
      ],
    },
    boardClassificationKey: 'nh.zba_variance',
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
    configs: [{ kind: 'regional_contacts', key: 'default', body: ALDER_POND_CONTACTS }],
    townName: 'Town of Alder Pond',
    boardNames: [
      { kind: 'planning_board', name: 'Alder Pond Planning Board', shortName: 'Planning Board' },
      {
        kind: 'zba',
        name: 'Alder Pond Zoning Board of Adjustment',
        shortName: 'Zoning Board of Adjustment',
      },
    ],
  },
  types: [
    { key: 'BP', source: { starterId: 'nh.starter.building' } },
    { key: 'TS', source: { starterId: 'nh.starter.temporary_structure' } },
    { key: 'AR', source: { starterId: 'nh.starter.alarm_registration' } },
    { key: 'VAR', source: { starterId: 'nh.starter.zba_variance' } },
    { key: 'SPR', source: { starterId: 'nh.starter.pb_site_plan' } },
  ],
  intake: {
    typeKey: 'BP',
    values: {
      work_type: 'building',
      description: 'Build a detached garage at Alder Pond.',
      classification: 'residential',
      dwelling_units: 1,
    },
    startDates: dates('2027-11-24', '2027-12-23'),
  },
  notices: NH_NOTICE_CASES,
  decisions: NH_DECISION_CASES,
  permit: {
    typeKey: 'TS',
    values: {
      description: 'Event tent on the Alder Pond common.',
      structure_kind: 'tent',
    },
    receivedOn: date('2027-03-01'),
    decidedOn: date('2027-03-02'),
  },
  runOut: NH_RUN_OUT_CASES,
  windowsShownBy: { decisions: [], permit: ['nh.appeal.admin_to_zba'] },
  enforcement: [
    {
      label: 'zoning order served',
      provisionKind: 'zoning_ordinance',
      procedure: { kind: 'order', judgment: false },
      planDates: dates('2027-03-02', '2027-03-22', '2027-03-23'),
    },
    {
      label: 'zoning order to judgment',
      provisionKind: 'zoning_ordinance',
      procedure: { kind: 'order', judgment: true },
      planDates: dates('2027-06-19', '2027-07-06', '2027-07-07'),
    },
    {
      label: 'building code order to judgment',
      provisionKind: 'building_code',
      procedure: { kind: 'order', judgment: true },
      planDates: dates('2027-06-19', '2027-07-06', '2027-07-07'),
    },
  ],
  records: {
    receivedOn: date('2026-10-30'),
    secondReceivedOn: date('2026-11-02'),
    respondedOn: date('2026-11-06'),
    statedDate: date('2026-11-30'),
  },
}
