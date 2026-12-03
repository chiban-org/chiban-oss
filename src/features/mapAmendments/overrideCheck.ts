import type { DecisionCondition } from '@/db/schema'
import type { GateResult } from '@/features/gates/evaluateGates'
import type { CivilDate } from '@/types/civilDate'
import type {
  LegislativePath,
  LegislativeResult,
  NoneReason,
  PlanFinding,
  RecommendationResult,
} from './recommendationTypes'

export interface LegislativeActionInput {
  applicationId: string
  votedOn: CivilDate
  result: LegislativeResult
  path: LegislativePath
  legislativeHearingId?: string
  conditions: DecisionCondition[]
  findings: string
  planFinding: PlanFinding | null
  votesYes: number
  votesNo: number
  bodySize: number
}

export type LegislativeActionError =
  | 'forbidden'
  | 'not_found'
  | 'not_a_map_amendment'
  | 'not_transmitted'
  | 'no_request'
  | 'before_request'
  | 'before_transmittal'
  | 'future_date'
  | 'after_deadline'
  | 'already_acted'
  | 'majority_of_entire_body_required'
  | 'findings_required'
  | 'plan_finding_required'
  | 'path_inconsistent'
  | 'own_hearing_missing'
  | 'votes_inconsistent'
  | 'motion_failed'
  | 'conditions_mismatch'
  | 'invalid_state'
  | 'appeal_filed'
  | 'application_closed'
  | 'fees_incomplete'
  | 'approval_fees_paid'
  | { gateBlocked: GateResult[] }

export interface ActionKind {
  override: boolean
  tieAdoption: boolean
  lapseAdoption: boolean
}

type Forwarded = Exclude<RecommendationResult, 'tie'>

function conditionKeys(conditions: readonly DecisionCondition[]): string[] {
  return conditions.map((c) => JSON.stringify([c.code, c.text.trim(), c.precedent])).sort()
}

function sameConditions(a: readonly DecisionCondition[], b: readonly DecisionCondition[]): boolean {
  const left = conditionKeys(a)
  const right = conditionKeys(b)
  return left.length === right.length && left.every((key, i) => key === right[i])
}

export function isAdopting(result: LegislativeResult): boolean {
  return result !== 'denied'
}

export function classifyAction(
  rec: { result: Forwarded; noneReason: NoneReason | null; conditions: DecisionCondition[] },
  action: { result: LegislativeResult; conditions: DecisionCondition[] },
): ActionKind {
  const adopting = isAdopting(action.result)
  if (rec.result === 'none') {
    const tie = rec.noneReason === 'tie_unbroken'
    return { override: false, tieAdoption: adopting && tie, lapseAdoption: adopting && !tie }
  }
  const recommended = rec.result !== 'disapprove'
  const override =
    recommended !== adopting || (adopting && !sameConditions(rec.conditions, action.conditions))
  return { override, tieAdoption: false, lapseAdoption: false }
}

function shapeProblem(input: LegislativeActionInput): LegislativeActionError | null {
  if (input.bodySize < 1 || input.votesYes + input.votesNo > input.bodySize) {
    return 'votes_inconsistent'
  }
  const conditioned = input.result === 'adopted_with_conditions'
  return conditioned === input.conditions.length > 0 ? null : 'conditions_mismatch'
}

function reasonsProblem(input: LegislativeActionInput): LegislativeActionError | null {
  if (input.findings.trim() === '') return 'findings_required'
  if (isAdopting(input.result) && input.planFinding === null) return 'plan_finding_required'
  return null
}

export function actionProblem(
  kind: ActionKind,
  input: LegislativeActionInput,
): LegislativeActionError | null {
  const shape = shapeProblem(input)
  if (shape !== null) return shape
  if (input.votesYes <= input.votesNo) return 'motion_failed'
  if (kind.override || kind.tieAdoption) {
    if (input.votesYes < Math.floor(input.bodySize / 2) + 1) {
      return 'majority_of_entire_body_required'
    }
    const reasons = reasonsProblem(input)
    if (reasons !== null) return reasons
    return input.path === 'adopted_recommendation' ? 'path_inconsistent' : null
  }
  if (kind.lapseAdoption) {
    const reasons = reasonsProblem(input)
    if (reasons !== null) return reasons
    return input.path === 'adopted_recommendation' ? 'path_inconsistent' : null
  }
  return input.path === 'own_hearing' ? reasonsProblem(input) : null
}
