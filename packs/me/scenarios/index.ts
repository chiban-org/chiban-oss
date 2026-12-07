import type { PackScenarios } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { ME_DECISION_CASES, ME_NOTICE_CASES } from './boardCases'
import { ME_RUN_OUT_CASES } from './runOutCases'

const dates = (...isos: string[]): CivilDate[] => isos as CivilDate[]
const date = (iso: string): CivilDate => iso as CivilDate

const ME_TEST_CONTACTS = {
  key: 'default',
  commission: null,
  agencies: {},
  municipalities: [
    {
      key: 'pine_river',
      name: 'Town of Pine River',
      mailingAddress: '4 Town Hall Road, Pine River',
      clerk: { name: 'Pine River Town Clerk', mailingAddress: '4 Town Hall Road, Pine River' },
      reviewingAuthority: {
        name: 'Pine River Planning Board',
        mailingAddress: '6 Board Lane, Pine River',
      },
    },
    {
      key: 'dunmore',
      name: 'Town of Dunmore',
      mailingAddress: '9 Common Street, Dunmore',
      clerk: { name: 'Dunmore Town Clerk', mailingAddress: '9 Common Street, Dunmore' },
    },
  ],
  waterSuppliers: [
    {
      key: 'fernhollow_water',
      name: 'Fernhollow Water District',
      mailingAddress: '2 Pump Road, Fernhollow',
    },
  ],
}

export const ME_SCENARIOS: PackScenarios = {
  packId: 'me',
  world: {
    buildingType: {
      classification: 'me.building_permit',
      bindings: [
        'me.bp.decision',
        'me.bp.code_edition',
        'me.bp.code_edition_recorded',
        'town.bp.validity',
        'town.bp.expiration',
        'me.boa.variance_recorded',
      ],
    },
    boardClassificationKey: 'me.boa_variance',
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
    configs: [{ kind: 'regional_contacts', key: 'default', body: ME_TEST_CONTACTS }],
    townName: 'Town of Fernhollow',
    boardNames: [
      { kind: 'planning_board', name: 'Fernhollow Planning Board', shortName: 'Planning Board' },
      { kind: 'zba', name: 'Fernhollow Board of Appeals', shortName: 'Board of Appeals' },
    ],
  },
  types: [
    { key: 'BP', source: { starterId: 'me.starter.building' } },
    { key: 'SLZ', source: { starterId: 'me.starter.shoreland' } },
    { key: 'SG', source: { starterId: 'me.starter.sign' } },
    { key: 'IP', source: { starterId: 'me.starter.internal_plumbing' } },
    { key: 'VAR', source: { starterId: 'me.starter.boa_variance' } },
    { key: 'SUB', source: { starterId: 'me.starter.pb_subdivision' } },
    { key: 'SPR', source: { starterId: 'me.starter.pb_site_plan' } },
  ],
  intake: {
    typeKey: 'BP',
    values: {
      description: 'Build a detached garage on Osprey Lane.',
      classification: 'residential',
      dwelling_units: 1,
    },
    startDates: dates('2027-04-16'),
  },
  notices: ME_NOTICE_CASES,
  decisions: ME_DECISION_CASES,
  permit: {
    typeKey: 'SG',
    values: { description: 'Roadside sign for the Fernhollow market.', sign_area_sq_ft: 24 },
    receivedOn: date('2027-03-01'),
    decidedOn: date('2027-03-02'),
  },
  runOut: ME_RUN_OUT_CASES,
  windowsShownBy: {
    decisions: ['me.appeal.significant_final', 'me.appeal.significant_denial'],
    permit: ['me.appeal.admin_to_boa'],
  },
  enforcement: [
    {
      label: 'shoreland cure',
      provisionKind: 'zoning_ordinance',
      procedure: { kind: 'cure', ruleKey: 'me.enf.cure' },
      planDates: dates('2027-03-02', '2027-03-11', '2027-03-12'),
    },
  ],
  records: {
    receivedOn: date('2026-10-30'),
    secondReceivedOn: date('2026-11-02'),
    respondedOn: date('2026-11-06'),
    statedDate: date('2026-11-30'),
  },
}
