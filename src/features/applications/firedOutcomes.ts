import type { DbOrTx } from '@/db/client'
import { shownRunnerOutcome } from '@/features/lifecycle/readers/shownRunnerOutcome'
import type { CivilDate } from '@/types/civilDate'

export type ShownResult = 'refused' | 'approved' | 'recommendation_final'

export interface ShownOutcome {
  result: ShownResult
  firedOn: CivilDate
  dueOn: CivilDate
  legalEffectiveOn: CivilDate | null
  citation: string
}

export async function shownOutcomeOf(
  db: DbOrTx,
  applicationId: string,
): Promise<ShownOutcome | null> {
  return (await shownRunnerOutcome(db, applicationId)) ?? null
}
