import type { TypeShape } from '@/test/lifecycleParity'

export const CORE_WORKFLOW_OF: Record<string, TypeShape> = {
  'ky.starter.building_commercial': {
    allowsDirectIssue: false,
    closesOn: 'certificate_of_occupancy',
  },
  'ky.starter.building_single_family': {
    allowsDirectIssue: true,
    closesOn: 'certificate_of_occupancy',
  },
  'ky.starter.electrical': { allowsDirectIssue: true, closesOn: 'final_inspection_passed' },
  'ky.starter.boa_variance': { allowsDirectIssue: false, closesOn: 'staff_closes' },
  'ky.starter.boa_conditional_use': { allowsDirectIssue: false, closesOn: 'staff_closes' },
  'ky.starter.boa_admin_appeal': { allowsDirectIssue: false, closesOn: 'staff_closes' },
  'ky.starter.pc_preliminary_plat': { allowsDirectIssue: false, closesOn: 'staff_closes' },
  'ky.starter.pc_final_plat': { allowsDirectIssue: false, closesOn: 'staff_closes' },
}
