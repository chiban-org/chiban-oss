import type { DbOrTx } from '@/db/client'
import {
  clockOperationOfLawEffects,
  recommendationFinalBody,
} from '@/features/clocks/operationOfLawRule'
import { latestRecommendation } from './recommendationRows'
import type { NoneReason } from './recommendationTypes'

const WHY_NONE: Readonly<Record<NoneReason, string>> = {
  tie_unbroken: 'The commission tied and did not break the tie, so it made no recommendation.',
  lapsed: 'The commission did not recommend in time, so it made no recommendation.',
}

const NO_OUTCOME =
  'The statute gives no outcome when this date passes, and the legislative body must still act on the application.'

export async function noRecommendationConsequence(
  db: DbOrTx,
  clock: { applicationId: string; ruleKey: string; ruleVersion: number },
): Promise<string | null> {
  if (recommendationFinalBody(clockOperationOfLawEffects(clock)) !== 'legislative') return null
  const latest = await latestRecommendation(db, clock.applicationId)
  if (latest?.result !== 'none' || latest.noneReason === null) return null
  return `${WHY_NONE[latest.noneReason]} ${NO_OUTCOME}`
}
