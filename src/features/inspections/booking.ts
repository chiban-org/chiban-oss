import type { StateCategory } from '@/features/packs/schema/stateCategories'

export const INSPECTION_BOOKINGS = ['pending', 'held', 'none'] as const
export type InspectionBooking = (typeof INSPECTION_BOOKINGS)[number]

export function bookingFor(category: StateCategory): InspectionBooking {
  if (category === 'intake') return 'pending'
  if (category === 'open') return 'held'
  return 'none'
}
