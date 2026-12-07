import { AppError, ErrorIds } from '@/constants/errorIds'

export function hearingApplicationId(hearing: { applicationId: string | null }): string {
  if (hearing.applicationId === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'this hearing is not owned by an application')
  }
  return hearing.applicationId
}
