import { KY_AFFIDAVIT_DOCUMENT } from './building'
import { doc, permitStarter, setYourFeeLine } from './permitParts'

export const KY_SINGLE_FAMILY_STARTER = permitStarter({
  id: 'ky.starter.building_single_family',
  prefix: 'SF',
  slug: 'sf',
  label: 'Single-family building permit',
  classification: 'ky.bp_single_family',
  payTiming: 'at_approval',
  fields: [
    {
      key: 'floor_area_sq_ft',
      label: 'Floor area (sq ft)',
      type: 'decimal',
      required: true,
      validation: { min: 0, max: 10000000 },
    },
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
