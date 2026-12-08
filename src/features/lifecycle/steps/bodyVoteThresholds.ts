import type { OnlyWhen } from '@/features/packs/schema/factConditions'
import { bodyVoteDenominator } from './bodyVoteDenominator'
import type { OutcomeRule, VotesRule } from './bodyVoteParams'
import type { StepAction } from './params'

export interface VoteKindFlags {
  override: boolean
  tieAdoption: boolean
}

interface Threshold {
  when?: OnlyWhen
  override?: boolean
  basis?: string[]
  outcomes?: string[]
  votes: VotesRule
  requires?: string[]
  forbidsBasis?: string[]
}

export function text(payload: Record<string, unknown>, key: string): string {
  const value = payload[key]
  return typeof value === 'string' ? value.trim() : ''
}

export function present(payload: Record<string, unknown>, key: string): boolean {
  return text(payload, key) !== ''
}

type CountedRule =
  | 'majority_of_entire_body'
  | 'majority_plus_one_of_entire_body'
  | { readonly fraction: readonly [number, number] }
  | { readonly count: number }
  | { readonly bySize: readonly { readonly size: number; readonly votes: number }[] }

export function requiredVotes(votes: CountedRule, base: number, seats: number): number | null {
  if (votes === 'majority_of_entire_body') return Math.floor(base / 2) + 1
  if (votes === 'majority_plus_one_of_entire_body') return Math.floor(base / 2) + 2
  if ('fraction' in votes) return Math.ceil((base * votes.fraction[0]) / votes.fraction[1])
  if ('count' in votes) return votes.count
  const exact = votes.bySize.find((r) => r.size === seats)
  const below = votes.bySize
    .filter((r) => r.size < seats)
    .reduce<{ size: number; votes: number } | undefined>(
      (best, r) => (best === undefined || r.size > best.size ? r : best),
      undefined,
    )
  const row = exact ?? below
  return row?.votes ?? null
}

function countProblem(
  votes: VotesRule,
  payload: Record<string, unknown>,
  size: () => number,
): string | null {
  const forCount = Number(payload.votes_for)
  if (votes === 'majority_of_those_voting') return null
  if (votes === 'unanimous_of_present') {
    const present = forCount + Number(payload.votes_against) + Number(payload.votes_abstain ?? 0)
    return forCount >= 1 && forCount === present ? null : 'unanimity_required'
  }
  const needed = requiredVotes(votes, size(), Number(payload.body_size))
  if (needed === null) return 'board_size_not_listed'
  if (forCount >= needed) return null
  return votes === 'majority_of_entire_body'
    ? 'majority_of_entire_body_required'
    : 'threshold_not_met'
}

function thresholdFor(
  params: StepAction,
  payload: Record<string, unknown>,
  kind: VoteKindFlags,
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
  const counted = countProblem(threshold.votes, payload, size)
  if (counted !== null) return counted
  const missing = requiresProblem(threshold.requires ?? [], payload)
  if (missing !== null) return missing
  if ((threshold.forbidsBasis ?? []).includes(text(payload, 'basis'))) return 'basis_inconsistent'
  return null
}

export function requiresProblem(
  keys: readonly string[],
  payload: Record<string, unknown>,
): string | null {
  const missing = keys.find((key) => !present(payload, key))
  if (missing === undefined) return null
  return missing === 'findings' ? 'findings_required' : `field_required:${missing}`
}

export function outcomeRuleProblem(
  params: StepAction,
  payload: Record<string, unknown>,
  factsHold: (when: OnlyWhen) => boolean,
): string | null {
  const outcome = String(payload.outcome)
  const rules = ((params.outcomeRules as OutcomeRule[] | undefined) ?? []).filter(
    (rule) => rule.outcomes.includes(outcome) && factsHold(rule.when),
  )
  for (const rule of rules) {
    if (rule.blocked === true) return `outcome_blocked:${outcome}`
    const missing = requiresProblem(rule.requires ?? [], payload)
    if (missing !== null) return missing
  }
  return null
}

export interface CountedVote {
  params: StepAction
  payload: Record<string, unknown>
  kind: VoteKindFlags
  factsHold: (when: OnlyWhen) => boolean
  disqualified: number
}

export function thresholdCarries(vote: CountedVote): boolean {
  const { params, payload, kind, factsHold, disqualified } = vote
  const threshold = thresholdFor(params, payload, kind, factsHold)
  if (threshold === null) return true
  return (
    countProblem(threshold.votes, payload, () => denominatorOf(params, payload, disqualified)) ===
    null
  )
}

export function thresholdOutcome(vote: CountedVote): string | null {
  const { params, payload, kind, factsHold, disqualified } = vote
  const threshold = thresholdFor(params, payload, kind, factsHold)
  if (threshold === null) return null
  return thresholdProblem(threshold, payload, () => denominatorOf(params, payload, disqualified))
}
