import { and, eq, type SQL } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { clocks } from '@/db/schema'

export function clockApplicationId(clock: { id: string; applicationId: string | null }): string {
  if (clock.applicationId === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'A clock has no application', { clockId: clock.id })
  }
  return clock.applicationId
}

export function clocksOfApplication(applicationId: string): SQL {
  return and(eq(clocks.caseKind, 'application'), eq(clocks.caseId, applicationId)) as SQL
}
