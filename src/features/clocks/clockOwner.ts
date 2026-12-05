import { AppError, ErrorIds } from '@/constants/errorIds'

export function clockApplicationId(clock: { id: string; applicationId: string | null }): string {
  if (clock.applicationId === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'A clock has no application', { clockId: clock.id })
  }
  return clock.applicationId
}
