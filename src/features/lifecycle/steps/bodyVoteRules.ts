import type { DecisionCondition } from '@/db/schema'
import { parseConditions } from '@/features/decisions/formParsing'
import type { OnlyWhen } from '@/features/packs/schema/factConditions'
import { bodyVoteDenominator } from './bodyVoteDenominator'
import type { StepAction } from './params'

export interface PriorVote {
  outcome: string
  conditions: DecisionCondition[]
  noneReason: 'lapsed' | 'tie_unbroken' | null
}

export interface VoteKind {
  override: boolean
  tieAdoption: boolean
  lapseAdoption: boolean
}

export const NO_PRIOR_OUTCOME = 'none'
const TIE = 'tie'
const DENIED = 'denied'

export function conditionsOf(text: unknown): DecisionCondition[] {
  return typeof text === 'string' ? parseConditions(text) : []
}

function conditionKeys(conditions: readonly DecisionCondition[]): string[] {
  return conditions.map((c) => JSON.stringify([c.code, c.text.trim(), c.precedent])).sort()
}

function sameConditions(a: readonly DecisionCondition[], b: readonly DecisionCondition[]): boolean {
  const left = conditionKeys(a)
  const right = conditionKeys(b)
  return left.length === right.length && left.every((key, i) => key === right[i])
}

export function classifyAgainst(
  prior: PriorVote | null,
  move: { outcome: string; conditions: DecisionCondition[] },
): VoteKind {
  const adopting = move.outcome !== DENIED
  if (prior === null) return { override: false, tieAdoption: false, lapseAdoption: false }
  if (prior.outcome === NO_PRIOR_OUTCOME) {
    const tie = prior.noneReason === 'tie_unbroken'
    return { override: false, tieAdoption: adopting && tie, lapseAdoption: adopting && !tie }
  }
  const recommended = prior.outcome !== DENIED
  const override =
    recommended !== adopting || (adopting && !sameConditions(prior.conditions, move.conditions))
  return { override, tieAdoption: false, lapseAdoption: false }
}

interface Threshold {
  when?: OnlyWhen
  override?: boolean
  basis?: string[]
  outcomes?: string[]
  votes: 'majority_of_those_voting' | 'majority_of_entire_body'
  requires?: string[]
  forbidsBasis?: string[]
}

function text(payload: Record<string, unknown>, key: string): string {
  const value = payload[key]
  return typeof value === 'string' ? value.trim() : ''
}

function present(payload: Record<string, unknown>, key: string): boolean {
  return text(payload, key) !== ''
}

function ballots(payload: Record<string, unknown>): number {
  return (
    Number(payload.votes_for ?? 0) +
    Number(payload.votes_against ?? 0) +
    Number(payload.votes_abstain ?? 0)
  )
}

function moreBallotsThanEligible(
  params: StepAction,
  payload: Record<string, unknown>,
  disqualified: number,
): boolean {
  if (params.denominator !== 'eligible') return false
  if (typeof payload.body_size !== 'number') return true
  const eligible = Number(payload.body_size) - disqualified - Number(payload.votes_recused ?? 0)
  return ballots(payload) > eligible
}

function shapeProblem(
  params: StepAction,
  payload: Record<string, unknown>,
  disqualified: number,
): string | null {
  const bodySize = payload.body_size
  const forCount = Number(payload.votes_for)
  const against = Number(payload.votes_against)
  if (
    params.bodySize === true &&
    (typeof bodySize !== 'number' || bodySize < 1 || forCount + against > bodySize)
  ) {
    return 'votes_inconsistent'
  }
  if (moreBallotsThanEligible(params, payload, disqualified)) return 'votes_inconsistent'
  if (params.conditions === true) {
    const conditioned = payload.outcome === 'approved_with_conditions'
    if (conditioned !== present(payload, 'conditions')) return 'conditions_mismatch'
  }
  return null
}

function motionProblem(payload: Record<string, unknown>): string | null {
  const forCount = Number(payload.votes_for)
  const against = Number(payload.votes_against)
  if (payload.outcome === TIE) return forCount === against ? null : 'votes_not_tied'
  if (forCount > against) return null
  return forCount === against ? 'votes_tied' : 'motion_failed'
}

function defeatedMotionRecords(params: StepAction, payload: Record<string, unknown>): boolean {
  const outcomes = (params.defeatedMotionOutcomes as string[] | undefined) ?? []
  return (
    outcomes.includes(String(payload.outcome)) &&
    Number(payload.votes_for) <= Number(payload.votes_against)
  )
}

function thresholdFor(
  params: StepAction,
  payload: Record<string, unknown>,
  kind: VoteKind,
  factsHold: (when: OnlyWhen) => boolean,
): Threshold | null {
  const thresholds = (params.thresholds as Threshold[] | undefined) ?? []
  const wantsOverride = kind.override || kind.tieAdoption
  return (
    thresholds.find(
      (t) =>
        (t.override ?? false) === wantsOverride &&
        (t.basis === undefined || t.basis.includes(text(payload, 'basis'))) &&
        (t.outcomes === undefined || t.outcomes.includes(String(payload.outcome))) &&
        (t.when === undefined || factsHold(t.when)),
    ) ?? null
  )
}

function denominatorOf(
  params: StepAction,
  payload: Record<string, unknown>,
  disqualified: number,
): number {
  const count = (key: string) => Number(payload[key] ?? 0)
  const mode = params.denominator
  return bodyVoteDenominator(
    {
      ...(mode === 'seats' || mode === 'present' || mode === 'eligible'
        ? { denominator: mode }
        : {}),
      ...(typeof params.floor === 'number' ? { floor: params.floor } : {}),
    },
    {
      seats: Number(payload.body_size),
      present: count('votes_for') + count('votes_against') + count('votes_abstain'),
      disqualified,
      recusedInVote: count('votes_recused'),
    },
  )
}

function thresholdProblem(
  threshold: Threshold,
  payload: Record<string, unknown>,
  size: () => number,
): string | null {
  if (threshold.votes === 'majority_of_entire_body') {
    const body = size()
    if (Number(payload.votes_for) < Math.floor(body / 2) + 1) {
      return 'majority_of_entire_body_required'
    }
  }
  for (const key of threshold.requires ?? []) {
    if (!present(payload, key))
      return key === 'findings' ? 'findings_required' : `field_required:${key}`
  }
  if ((threshold.forbidsBasis ?? []).includes(text(payload, 'basis'))) return 'basis_inconsistent'
  return null
}

function requiredFieldProblem(params: StepAction, payload: Record<string, unknown>): string | null {
  const rules =
    (params.requiredFields as { outcomes: string[]; fields: string[] }[] | undefined) ?? []
  for (const rule of rules) {
    if (!rule.outcomes.includes(String(payload.outcome))) continue
    const missing = rule.fields.find((key) => !present(payload, key))
    if (missing !== undefined) return `field_required:${missing}`
  }
  return null
}

export function votingProblem(
  params: StepAction,
  payload: Record<string, unknown>,
  kind: VoteKind,
  factsHold: (when: OnlyWhen) => boolean,
  disqualified = 0,
): string | null {
  const shape = shapeProblem(params, payload, disqualified)
  if (shape !== null) return shape
  if (params.uncounted === true || defeatedMotionRecords(params, payload)) {
    return requiredFieldProblem(params, payload)
  }
  const motion = motionProblem(payload)
  if (motion !== null) return motion
  const threshold = thresholdFor(params, payload, kind, factsHold)
  if (threshold !== null) {
    const failed = thresholdProblem(threshold, payload, () =>
      denominatorOf(params, payload, disqualified),
    )
    if (failed !== null) return failed
  }
  return requiredFieldProblem(params, payload)
}
