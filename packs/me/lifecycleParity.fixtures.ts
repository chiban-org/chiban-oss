import { type Edge, recordedEdges } from '@/test/lifecycleParity'

export const RECORDED_EDGES_OF: Readonly<Record<string, readonly Edge[]>> = {
  'me.starter.building': recordedEdges(false),
  'me.starter.shoreland': recordedEdges(false),
  'me.starter.land_use': recordedEdges(false),
  'me.starter.internal_plumbing': recordedEdges(true),
  'me.starter.subsurface_wastewater': recordedEdges(false),
  'me.starter.seasonal_conversion': recordedEdges(false),
  'me.starter.demolition': recordedEdges(false),
  'me.starter.sign': recordedEdges(false),
  'me.starter.boa_variance': recordedEdges(false),
  'me.starter.boa_admin_appeal': recordedEdges(false),
  'me.starter.pb_subdivision': recordedEdges(false),
  'me.starter.pb_site_plan': recordedEdges(false),
}
