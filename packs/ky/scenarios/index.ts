import type { PackScenarios } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { KY_DECISION_CASES, KY_NOTICE_CASES } from './boardCases'
import { KY_MA_TYPE } from './mapAmendmentCases'
import { KY_RUN_OUT_CASES } from './runOutCases'

const dates = (...isos: string[]): CivilDate[] => isos as CivilDate[]
const date = (iso: string): CivilDate => iso as CivilDate

export const KY_TEST_CONTACTS = {
  key: 'default',
  commission: null,
  agencies: {
    administrative_official: {
      name: 'Administrative official',
      mailingAddress: '1 City Hall Plaza, Larkhaven',
    },
  },
  municipalities: [
    {
      key: 'brindle_fork',
      name: 'City of Brindle Fork',
      mailingAddress: '3 Market Street, Brindle Fork',
      reviewingAuthority: {
        name: 'Tessaly County Planning Commission',
        mailingAddress: '8 Courthouse Square, Tessaly County',
      },
    },
  ],
  waterSuppliers: [],
}

export const KY_SCENARIOS: PackScenarios = {
  packId: 'ky',
  world: {
    buildingType: { classification: 'ky.bp_commercial', bindings: [] },
    boardClassificationKey: 'ky.boa_variance',
    meetingDates: dates(
      '2027-01-26',
      '2027-02-09',
      '2027-02-19',
      '2027-03-09',
      '2027-03-10',
      '2027-03-23',
      '2027-03-24',
      '2027-03-25',
      '2027-04-13',
      '2027-04-14',
      '2027-04-15',
      '2027-04-28',
      '2027-05-11',
      '2027-05-12',
      '2027-05-26',
      '2027-06-04',
      '2027-07-14',
    ),
    configs: [{ kind: 'regional_contacts', key: 'default', body: KY_TEST_CONTACTS }],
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
  types: [
    { key: 'BP', source: { starterId: 'ky.starter.building_commercial' } },
    { key: 'SF', source: { starterId: 'ky.starter.building_single_family' } },
    { key: 'EL', source: { starterId: 'ky.starter.electrical' } },
    KY_MA_TYPE,
    { key: 'VAR', source: { starterId: 'ky.starter.boa_variance' } },
    { key: 'CU', source: { starterId: 'ky.starter.boa_conditional_use' } },
    { key: 'AA', source: { starterId: 'ky.starter.boa_admin_appeal' } },
    { key: 'PP', source: { starterId: 'ky.starter.pc_preliminary_plat' } },
    { key: 'FP', source: { starterId: 'ky.starter.pc_final_plat' } },
  ],
  intake: {
    typeKey: 'BP',
    values: {
      description: 'Add a 2,400 square foot warehouse addition on Mill Road.',
      stories: 1,
      floor_area_sq_ft: 2400,
      occupancy_group: 'S',
      occupant_load: 12,
      church: 'no',
      frozen_food_locker_plant: 'no',
    },
    startDates: dates('2027-04-16'),
  },
  notices: KY_NOTICE_CASES,
  decisions: KY_DECISION_CASES,
  permit: {
    typeKey: 'EL',
    values: {
      description: 'Rewire the Mill Road warehouse.',
      work_by: 'owner',
      license_exception: 'homeowner_or_farmer',
    },
    receivedOn: date('2027-03-01'),
    decidedOn: date('2027-03-02'),
  },
  runOut: KY_RUN_OUT_CASES,
  windowsShownBy: { decisions: ['ky.appeal.boa_court'], permit: [] },
  enforcement: [
    {
      label: 'citation upheld at hearing',
      provisionKind: 'other_local_ordinance',
      procedure: { kind: 'citation', branch: 'hearing_upheld' },
      planDates: dates('2027-03-05', '2027-03-30', '2027-04-30'),
    },
  ],
  records: {
    receivedOn: date('2027-02-05'),
    secondReceivedOn: date('2027-02-08'),
    respondedOn: date('2027-02-16'),
    statedDate: date('2027-03-05'),
    inspection: { place: 'City Hall, records room', time: '9:00 a.m. to 4:00 p.m.' },
  },
}
