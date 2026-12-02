import type { CoreState } from '@/features/applications/states'
import { loadPack } from '@/features/packs/loadPack'
import type { OperationOfLawResult, OperationOfLawTrigger, PackRule } from '@/features/packs/schema'

export interface OperationOfLawEffects {
  trigger: OperationOfLawTrigger
  result: OperationOfLawResult
  firesAutomatically: boolean
  offersRequest: boolean
  resultState: CoreState | null
  metByDecisionNotice: boolean
  metByDecision: boolean
  metByReviewRequest: boolean
  showsOutcomeAndAppeal: boolean
}

const RESULT_STATES: Record<OperationOfLawResult, CoreState | null> = {
  refused: 'denied',
  approved: 'decided',
  recommendation_final: null,
}

export function resultStateOf(result: OperationOfLawResult): CoreState | null {
  return RESULT_STATES[result]
}

export function operationOfLawEffects(rule: PackRule | undefined): OperationOfLawEffects | null {
  if (rule?.kind !== 'clock' || rule.consequence.kind !== 'by_operation_of_law') return null
  const { trigger, result, satisfiedBy, showsOutcomeAndAppeal } = rule.consequence
  return {
    trigger,
    result,
    firesAutomatically: trigger === 'automatic',
    offersRequest: trigger === 'on_request',
    resultState: resultStateOf(result),
    metByDecisionNotice: satisfiedBy === 'decision_notice',
    metByDecision: satisfiedBy === 'decision',
    metByReviewRequest: satisfiedBy === 'legislative_review_request',
    showsOutcomeAndAppeal,
  }
}

export function recommendationFinalBody(
  effects: OperationOfLawEffects | null,
): 'legislative' | 'commission' | null {
  if (effects?.result !== 'recommendation_final') return null
  if (effects.metByDecision) return 'legislative'
  return effects.metByReviewRequest ? 'commission' : null
}

function ruleOf(ruleKey: string, ruleVersion: number): PackRule | undefined {
  const rules = loadPack().rules.filter((r) => r.key === ruleKey)
  const latest = rules.reduce<PackRule | undefined>(
    (best, r) => (best === undefined || r.version > best.version ? r : best),
    undefined,
  )
  return rules.find((r) => r.version === ruleVersion) ?? latest
}

export function clockOperationOfLawEffects(clock: {
  ruleKey: string
  ruleVersion: number
}): OperationOfLawEffects | null {
  return operationOfLawEffects(ruleOf(clock.ruleKey, clock.ruleVersion))
}

export function clockOffersRequest(clock: { ruleKey: string; ruleVersion: number }): boolean {
  return clockOperationOfLawEffects(clock)?.offersRequest ?? false
}
