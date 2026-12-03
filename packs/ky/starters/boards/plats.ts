import { doc } from '../permitParts'
import { KY_PLANNING_COMMISSION_WORKFLOW, kyBoardStarter } from './shared'

const LOTS = {
  key: 'lots_proposed',
  label: 'Number of lots',
  type: 'integer',
  required: true,
  validation: { min: 1 },
} as const

export const KY_PRELIMINARY_PLAT_STARTER = kyBoardStarter({
  id: 'ky.starter.pc_preliminary_plat',
  prefix: 'PP',
  slug: 'pp',
  label: 'Preliminary plat',
  classification: 'ky.plat_preliminary',
  withRestrictionFees: true,
  fields: [LOTS],
  workflow: KY_PLANNING_COMMISSION_WORKFLOW,
  documents: [doc('plat_drawing', 'Preliminary plat drawing')],
})

export const KY_FINAL_PLAT_STARTER = kyBoardStarter({
  id: 'ky.starter.pc_final_plat',
  prefix: 'FP',
  slug: 'fp',
  label: 'Final plat',
  classification: 'ky.plat_final',
  withRestrictionFees: false,
  fields: [
    LOTS,
    {
      key: 'preliminary_plat_number',
      label: 'Preliminary plat number',
      type: 'text',
      required: true,
    },
  ],
  workflow: KY_PLANNING_COMMISSION_WORKFLOW,
  documents: [doc('plat_drawing', 'Final plat drawing')],
})
