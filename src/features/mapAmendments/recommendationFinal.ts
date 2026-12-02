import type { Tx } from '@/db/client'
import type { clocks } from '@/db/schema'
import type { OutcomeNodeKind } from '@/features/applications/outcomeNodes'
import {
  type OperationOfLawEffects,
  recommendationFinalBody,
} from '@/features/clocks/operationOfLawRule'
import type { DecisionOutcome } from '@/features/packs/schema'
import { addDays, type CivilDate } from '@/types/civilDate'
import { latestRecommendation } from './recommendationRows'
import { isDecidingResult, nodeOutcomeOfRecommendation } from './recommendationTypes'

type ClockRow = typeof clocks.$inferSelect

export type RecommendationFinalResolution =
  | { kind: 'no_outcome' }
  | {
      kind: 'fires'
      to: 'decided' | 'denied'
      legalEffectiveOn: CivilDate
      node: {
        kind: Extract<OutcomeNodeKind, 'legislative_decision' | 'planning_decision'>
        occurredOn: CivilDate
        outcome: DecisionOutcome
      }
    }

export async function resolveRecommendationFinal(
  tx: Tx,
  input: { applicationId: string; clock: ClockRow; effects: OperationOfLawEffects },
): Promise<RecommendationFinalResolution> {
  const body = recommendationFinalBody(input.effects)
  const latest = await latestRecommendation(tx, input.applicationId)
  if (body === null || latest === null || !isDecidingResult(latest.result)) {
    return { kind: 'no_outcome' }
  }
  const start = input.clock.startDate as CivilDate
  const legalEffectiveOn = body === 'legislative' ? addDays(start, input.clock.lengthValue) : start
  const outcome = nodeOutcomeOfRecommendation(latest.result)
  return {
    kind: 'fires',
    to: latest.result === 'disapprove' ? 'denied' : 'decided',
    legalEffectiveOn,
    node: {
      kind: body === 'legislative' ? 'legislative_decision' : 'planning_decision',
      occurredOn: legalEffectiveOn,
      outcome,
    },
  }
}
