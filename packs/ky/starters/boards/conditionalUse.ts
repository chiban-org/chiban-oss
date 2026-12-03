import { doc } from '../permitParts'
import { KY_CONDITIONAL_USE_NOTICE_TEXT } from './mapAmendmentTemplates'
import { KY_ABUTTER_NOTICE_LINE, KY_BOARD_OF_ADJUSTMENT_WORKFLOW, kyBoardStarter } from './shared'

export const KY_CONDITIONAL_USE_STARTER = kyBoardStarter({
  id: 'ky.starter.boa_conditional_use',
  prefix: 'CU',
  slug: 'cu',
  label: 'Conditional use permit',
  classification: 'ky.boa_conditional_use',
  withRestrictionFees: true,
  extraFeeLines: [KY_ABUTTER_NOTICE_LINE],
  fields: [
    { key: 'conditional_use', label: 'Conditional use applied for', type: 'text', required: true },
    {
      key: 'zoning_section',
      label: 'Zoning section that lists this conditional use (KRS 100.237(1))',
      type: 'text',
      required: true,
    },
  ],
  workflow: KY_BOARD_OF_ADJUSTMENT_WORKFLOW('staff_closes'),
  documents: [doc('site_plan', 'Site plan')],
  templates: [
    {
      key: 'cu-permit',
      label: 'Conditional use permit',
      kind: 'permit',
      body: '{{town.name}} conditional use permit {{application.number}}. Parcel {{parcel.displayId}}, {{parcel.siteAddress}}. Applicant {{party.applicant.name}}. Authorized under {{permit.zoningSection}}. Conditions: {{conditions.list}}. Fees: {{fees.totalFormatted}}.',
    },
    {
      key: 'cu-hearing-notice',
      label: 'Conditional use hearing notice',
      kind: 'hearing_notice',
      body: KY_CONDITIONAL_USE_NOTICE_TEXT,
    },
  ],
})
