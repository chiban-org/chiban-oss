import type { InspectionStanding } from '@/features/inspections/standing'
import type { OpenGroup } from './openGroups'

export function inspectionOpenGroup(standing: InspectionStanding): OpenGroup | null {
  if (standing === 'awaiting_booking') return 'inspection_requested'
  return standing === 'booked' ? 'inspection_scheduled' : null
}
