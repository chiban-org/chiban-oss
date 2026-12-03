import { doc } from '../permitParts'
import { KY_VARIANCE_NOTICE_TEXT } from './mapAmendmentTemplates'
import { KY_BOARD_OF_ADJUSTMENT_WORKFLOW, kyBoardStarter } from './shared'

export const KY_VARIANCE_STARTER = kyBoardStarter({
  id: 'ky.starter.boa_variance',
  prefix: 'VAR',
  slug: 'var',
  label: 'Variance',
  classification: 'ky.boa_variance',
  withRestrictionFees: true,
  fields: [
    { key: 'zoning_section', label: 'Zoning regulation section', type: 'text', required: true },
    { key: 'relief_requested', label: 'Relief requested', type: 'textarea', required: true },
    { key: 'hardship', label: 'Reasons the variance is needed', type: 'textarea', required: true },
  ],
  workflow: KY_BOARD_OF_ADJUSTMENT_WORKFLOW('staff_closes'),
  documents: [doc('site_plan', 'Site plan showing lot lines, buildings and setbacks')],
  templates: [
    {
      key: 'var-hearing-notice',
      label: 'Variance hearing notice',
      kind: 'hearing_notice',
      body: KY_VARIANCE_NOTICE_TEXT,
    },
  ],
})
