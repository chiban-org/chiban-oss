import type { InspectionStatus } from '@/db/schema'

export const INSPECTION_BOOKINGS = ['pending', 'held', 'none'] as const
export type InspectionBooking = (typeof INSPECTION_BOOKINGS)[number]

export function bookingFor(status: InspectionStatus): InspectionBooking {
  if (status === 'requested') return 'pending'
  if (status === 'scheduled') return 'held'
  return 'none'
}
