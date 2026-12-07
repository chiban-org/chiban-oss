import type { InspectionStatus } from '@/db/schema'
import type { OpenGroup } from './openGroups'

export function inspectionOpenGroup(status: InspectionStatus): OpenGroup | null {
  if (status === 'requested') return 'inspection_requested'
  return status === 'scheduled' ? 'inspection_scheduled' : null
}
