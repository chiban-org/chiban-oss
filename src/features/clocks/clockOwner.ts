import { and, eq, type SQL } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { clocks } from '@/db/schema'

export function clockApplicationId(clock: {
  id: string
  caseKind: string
  caseId: string
}): string {
  if (clock.caseKind !== 'application') {
    throw new AppError(ErrorIds.DB_INVARIANT, 'A clock has no application', { clockId: clock.id })
  }
  return clock.caseId
}

export function clocksOfApplication(applicationId: string): SQL {
  return and(eq(clocks.caseKind, 'application'), eq(clocks.caseId, applicationId)) as SQL
}
