import { type Edge, recordedEdges } from '@/test/lifecycleParity'

export const XX_RECORDED_EDGES_OF: Readonly<Record<string, readonly Edge[]>> = {
  'xx.building_permit': recordedEdges(false),
  'xx.trade_permit': recordedEdges(true),
  'xx.board_variance': recordedEdges(false),
}
