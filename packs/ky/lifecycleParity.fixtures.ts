import { type Edge, recordedEdges } from '@/test/lifecycleParity'

const NO_SUSPENSION = { suspension: false }

export const RECORDED_EDGES_OF: Readonly<Record<string, readonly Edge[]>> = {
  'ky.starter.building_commercial': recordedEdges(false, NO_SUSPENSION),
  'ky.starter.building_single_family': recordedEdges(true, NO_SUSPENSION),
  'ky.starter.electrical': recordedEdges(true, NO_SUSPENSION),
  'ky.starter.boa_variance': recordedEdges(false, NO_SUSPENSION),
  'ky.starter.boa_conditional_use': recordedEdges(false, NO_SUSPENSION),
  'ky.starter.boa_admin_appeal': recordedEdges(false, NO_SUSPENSION),
  'ky.starter.pc_preliminary_plat': recordedEdges(false, NO_SUSPENSION),
  'ky.starter.pc_final_plat': recordedEdges(false, NO_SUSPENSION),
}
