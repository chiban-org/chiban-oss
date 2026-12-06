import { type Edge, recordedEdges } from '@/test/lifecycleParity'

export const RECORDED_EDGES_OF: Readonly<Record<string, readonly Edge[]>> = {
  'ky.starter.building_commercial': recordedEdges(false),
  'ky.starter.building_single_family': recordedEdges(true),
  'ky.starter.electrical': recordedEdges(true),
  'ky.starter.boa_variance': recordedEdges(false),
  'ky.starter.boa_conditional_use': recordedEdges(false),
  'ky.starter.boa_admin_appeal': recordedEdges(false),
  'ky.starter.pc_preliminary_plat': recordedEdges(false),
  'ky.starter.pc_final_plat': recordedEdges(false),
}
