import type { CoreState } from '@/features/applications/states'
import { loadPack } from '@/features/packs/loadPack'
import {
  type OperationOfLawResult,
  type OperationOfLawTrigger,
  type PackRule,
  satisfierEvents,
} from '@/features/packs/schema'

export interface OperationOfLawEffects {
  trigger: OperationOfLawTrigger
  result: OperationOfLawResult
  firesAutomatically: boolean
  offersRequest: boolean
  resultState: CoreState | null
  metByDecisionNotice: boolean
  metByDecision: boolean
  showsOutcomeAndAppeal: boolean
}

const RESULT_STATES: Record<OperationOfLawResult, CoreState | null> = {
  refused: 'denied',
  approved: 'decided',
}

export function resultStateOf(result: OperationOfLawResult): CoreState | null {
  return RESULT_STATES[result]
}

export function operationOfLawEffects(rule: PackRule | undefined): OperationOfLawEffects | null {
  if (rule?.kind !== 'clock' || rule.consequence.kind !== 'by_operation_of_law') return null
  const { trigger, result, showsOutcomeAndAppeal } = rule.consequence
  const satisfiedBy = satisfierEvents(rule.satisfiedBy)
  return {
    trigger,
    result,
    firesAutomatically: trigger === 'automatic',
    offersRequest: trigger === 'on_request',
    resultState: resultStateOf(result),
    metByDecisionNotice: satisfiedBy.includes('decision_notice_sent'),
    metByDecision: satisfiedBy.includes('decided'),
    showsOutcomeAndAppeal,
  }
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
