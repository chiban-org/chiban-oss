import {
  KY_BUILDING_CONDITIONS,
  KY_BUILDING_DOCUMENTS,
  KY_BUILDING_FEE_LINE,
  KY_BUILDING_SUBSTEPS,
  permitStarter,
  yesNoField,
} from './permitParts'

const OCCUPANCY_GROUPS = [
  ['A', 'Assembly'],
  ['B', 'Business'],
  ['E', 'Educational'],
  ['F', 'Factory and industrial'],
  ['H', 'High hazard'],
  ['I', 'Institutional'],
  ['M', 'Mercantile'],
  ['R', 'Residential'],
  ['S', 'Storage'],
  ['U', 'Utility and miscellaneous'],
] as const

export const KY_BUILDING_STARTER = permitStarter({
  id: 'ky.starter.building_commercial',
  prefix: 'BP',
  slug: 'bp',
  label: 'Building permit',
  classification: 'ky.bp_commercial',
  payTiming: 'at_approval',
  allowsDirectIssue: false,
  fields: [
    {
      key: 'stories',
      label: 'Number of stories',
      type: 'integer',
      required: true,
      validation: { min: 1 },
    },
    {
      key: 'floor_area_sq_ft',
      label: 'Floor area (sq ft)',
      type: 'decimal',
      required: true,
      validation: { min: 0, max: 10000000 },
    },
    {
      key: 'occupancy_group',
      label: 'Occupancy group',
      type: 'select',
      required: true,
      options: OCCUPANCY_GROUPS.map(([value, name]) => ({
        value,
        label: `Group ${value}, ${name}`,
      })),
    },
    {
      key: 'occupant_load',
      label: 'Occupant load',
      type: 'integer',
      required: true,
      validation: { min: 0 },
    },
    yesNoField('church', 'Is the building a church?'),
    yesNoField('frozen_food_locker_plant', 'Is the building a frozen food locker plant?'),
  ],
  feeLines: [KY_BUILDING_FEE_LINE],
  conditions: KY_BUILDING_CONDITIONS,
  documents: KY_BUILDING_DOCUMENTS,
  substeps: KY_BUILDING_SUBSTEPS,
  closesOn: 'certificate_of_occupancy',
})
