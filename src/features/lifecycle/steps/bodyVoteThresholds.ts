import type { OnlyWhen } from '@/features/packs/schema/factConditions'
import { bodyVoteDenominator } from './bodyVoteDenominator'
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
  votes: 'majority_of_those_voting' | 'majority_of_entire_body'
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

export interface CountedVote {
  params: StepAction
  payload: Record<string, unknown>
  kind: VoteKindFlags
  factsHold: (when: OnlyWhen) => boolean
  disqualified: number
}

export function thresholdOutcome(vote: CountedVote): string | null {
  const { params, payload, kind, factsHold, disqualified } = vote
  const threshold = thresholdFor(params, payload, kind, factsHold)
  if (threshold === null) return null
  return thresholdProblem(threshold, payload, () => denominatorOf(params, payload, disqualified))
}
