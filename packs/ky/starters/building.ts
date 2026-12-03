import { KY_WORKERS_COMP_AFFIDAVIT } from '../building'
import { doc, permitStarter, setYourFeeLine, yesNoField } from './permitParts'

export const KY_AFFIDAVIT_DOCUMENT = doc(
  KY_WORKERS_COMP_AFFIDAVIT.key,
  KY_WORKERS_COMP_AFFIDAVIT.label,
  {
    help: `Required to file the application (${KY_WORKERS_COMP_AFFIDAVIT.citation.label}).`,
  },
)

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
  feeLines: [setYourFeeLine('building', 'Building permit fee', 'at_approval')],
  conditions: [
    {
      code: 'ZONING',
      text: 'Zoning compliance confirmed in writing',
      blocksIssuance: true,
    },
  ],
  documents: [
    KY_AFFIDAVIT_DOCUMENT,
    doc('construction_drawings', 'Construction drawings to scale', {
      help: 'Foundation, framing and each floor.',
    }),
    doc('site_plan', 'Site plan'),
  ],
  substeps: [
    { state: 'under_review', key: 'plan_review', label: 'Plan review' },
    { state: 'issued', key: 'inspections', label: 'Inspections' },
    { state: 'issued', key: 'co_pending', label: 'Certificate of occupancy pending' },
  ],
  closesOn: 'certificate_of_occupancy',
})
