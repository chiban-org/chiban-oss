import { type Edge, recordedEdges } from '@/test/lifecycleParity'

const NO_SUSPENSION = { suspension: false }

export const RECORDED_EDGES_OF: Readonly<Record<string, readonly Edge[]>> = {
  'me.starter.building': recordedEdges(false, NO_SUSPENSION),
  'me.starter.shoreland': recordedEdges(false, NO_SUSPENSION),
  'me.starter.land_use': recordedEdges(false, NO_SUSPENSION),
  'me.starter.internal_plumbing': recordedEdges(true, NO_SUSPENSION),
  'me.starter.subsurface_wastewater': recordedEdges(false, NO_SUSPENSION),
  'me.starter.seasonal_conversion': recordedEdges(false, NO_SUSPENSION),
  'me.starter.demolition': recordedEdges(false, NO_SUSPENSION),
  'me.starter.sign': recordedEdges(false, NO_SUSPENSION),
  'me.starter.boa_variance': recordedEdges(false, NO_SUSPENSION),
  'me.starter.boa_admin_appeal': recordedEdges(false, NO_SUSPENSION),
  'me.starter.pb_subdivision': recordedEdges(false, NO_SUSPENSION),
  'me.starter.pb_site_plan': recordedEdges(false, NO_SUSPENSION),
}
