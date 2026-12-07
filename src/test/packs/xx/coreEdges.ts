import { type Edge, recordedEdges } from '@/test/lifecycleParity'

const NO_SUSPENSION = { suspension: false }

export const XX_RECORDED_EDGES_OF: Readonly<Record<string, readonly Edge[]>> = {
  'xx.building_permit': recordedEdges(false, NO_SUSPENSION),
  'xx.trade_permit': recordedEdges(true, NO_SUSPENSION),
  'xx.board_variance': recordedEdges(false, NO_SUSPENSION),
}
