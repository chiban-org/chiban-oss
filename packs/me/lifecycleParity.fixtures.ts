import type { TypeShape } from '@/test/lifecycleParity'

export const CORE_WORKFLOW_OF: Readonly<Record<string, TypeShape>> = {
  'me.starter.building': { allowsDirectIssue: false, closesOn: 'certificate_of_occupancy' },
  'me.starter.shoreland': { allowsDirectIssue: false, closesOn: 'final_inspection_passed' },
  'me.starter.land_use': { allowsDirectIssue: false, closesOn: 'expiration' },
  'me.starter.internal_plumbing': { allowsDirectIssue: true, closesOn: 'final_inspection_passed' },
  'me.starter.subsurface_wastewater': {
    allowsDirectIssue: false,
    closesOn: 'final_inspection_passed',
  },
  'me.starter.seasonal_conversion': {
    allowsDirectIssue: false,
    closesOn: 'final_inspection_passed',
  },
  'me.starter.demolition': { allowsDirectIssue: false, closesOn: 'expiration' },
  'me.starter.sign': { allowsDirectIssue: false, closesOn: 'expiration' },
  'me.starter.boa_variance': { allowsDirectIssue: false, closesOn: 'staff_closes' },
  'me.starter.boa_admin_appeal': { allowsDirectIssue: false, closesOn: 'staff_closes' },
  'me.starter.pb_subdivision': { allowsDirectIssue: false, closesOn: 'staff_closes' },
  'me.starter.pb_site_plan': { allowsDirectIssue: false, closesOn: 'staff_closes' },
}
