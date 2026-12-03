import { doc } from '../permitParts'
import { KY_ADMIN_APPEAL_NOTICE_TEXT } from './mapAmendmentTemplates'
import { KY_BOARD_OF_ADJUSTMENT_WORKFLOW, kyBoardStarter } from './shared'

export const KY_ADMIN_APPEAL_STARTER = kyBoardStarter({
  id: 'ky.starter.boa_admin_appeal',
  prefix: 'AA',
  slug: 'aa',
  label: 'Administrative appeal',
  classification: 'ky.boa_admin_appeal',
  withRestrictionFees: false,
  withOwnerAuthorization: false,
  fields: [
    {
      key: 'appellant_interest',
      label: 'How the decision affects you or your property',
      type: 'textarea',
      required: true,
    },
    { key: 'decision_appealed', label: 'Decision appealed', type: 'text', required: true },
    {
      key: 'notice_received_on',
      label: "Date you received notice of the official's action",
      type: 'date',
      required: true,
      fact: 'appealedDecisionDate',
    },
    { key: 'decision_date', label: 'Date of the decision', type: 'date', required: true },
    { key: 'grounds', label: 'Grounds for the appeal', type: 'textarea', required: true },
  ],
  workflow: KY_BOARD_OF_ADJUSTMENT_WORKFLOW('staff_closes'),
  documents: [doc('decision_copy', 'Copy of the decision appealed')],
  templates: [
    {
      key: 'aa-hearing-notice',
      label: 'Administrative appeal hearing notice',
      kind: 'hearing_notice',
      body: KY_ADMIN_APPEAL_NOTICE_TEXT,
    },
  ],
})
