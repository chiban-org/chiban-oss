import {
  KY_BUILDING_CONDITIONS,
  KY_BUILDING_DOCUMENTS,
  KY_BUILDING_FEE_LINE,
  KY_BUILDING_SUBSTEPS,
  permitStarter,
} from './permitParts'

export const KY_SINGLE_FAMILY_STARTER = permitStarter({
  id: 'ky.starter.building_single_family',
  prefix: 'SF',
  slug: 'sf',
  label: 'Single-family building permit',
  classification: 'ky.bp_single_family',
  payTiming: 'at_approval',
  allowsDirectIssue: true,
  fields: [
    {
      key: 'floor_area_sq_ft',
      label: 'Floor area (sq ft)',
      type: 'decimal',
      required: true,
      validation: { min: 0, max: 10000000 },
    },
  ],
  feeLines: [KY_BUILDING_FEE_LINE],
  conditions: KY_BUILDING_CONDITIONS,
  documents: KY_BUILDING_DOCUMENTS,
  substeps: KY_BUILDING_SUBSTEPS,
  closesOn: 'certificate_of_occupancy',
})
