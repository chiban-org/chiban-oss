import type { DbOrTx } from '@/db/client'
import type { VotesRule } from '@/features/lifecycle/steps/bodyVoteParams'
import type { StepAction } from '@/features/lifecycle/steps/params'
import { childDecisionOf } from '@/features/lifecycle/steps/vocabulary/childDirected'
import { decideTransitionOf } from './voteParamChecks'

export interface BoardVoteChoices {
  noMajority: boolean
  votesNeeded: string | null
  directedConditions: string[]
}

const NAMED: Readonly<Record<string, string>> = {
  majority_of_those_voting: 'a majority of those voting',
  majority_of_entire_body: 'a majority of the entire body',
  majority_plus_one_of_entire_body: 'a majority of the entire body plus one',
  unanimous_of_present: 'the vote of every member present',
}

export function votesNeededText(votes: VotesRule): string {
  if (typeof votes === 'string') return NAMED[votes] ?? votes
  if ('fraction' in votes) return `${votes.fraction[0]} of every ${votes.fraction[1]} members`
  if ('count' in votes) return `${votes.count} votes for`
  return 'the votes the law lists for a board of this size'
}

interface BaseThreshold {
  when?: unknown
  override?: boolean
  outcomes?: unknown
  basis?: unknown
  votes: VotesRule
}

export function boardVoteChoicesOf(params: StepAction): BoardVoteChoices {
  const thresholds = (params.thresholds as BaseThreshold[] | undefined) ?? []
  const base = thresholds.find(
    (t) =>
      t.when === undefined &&
      t.override !== true &&
      t.outcomes === undefined &&
      t.basis === undefined,
  )
  return {
    noMajority: params.noMajority === true,
    votesNeeded: base === undefined ? null : votesNeededText(base.votes),
    directedConditions: [],
  }
}

export async function boardVoteChoices(
  db: DbOrTx,
  applicationId: string,
  signal: AbortSignal,
): Promise<BoardVoteChoices> {
  const transition = await decideTransitionOf(db, { applicationId }, signal)
  if (transition === null || transition.action.type !== 'body_vote') {
    return { noMajority: false, votesNeeded: null, directedConditions: [] }
  }
  const params = transition.action
  const link = (params.conditionsFrom as { link?: string } | undefined)?.link
  const child =
    link === undefined
      ? null
      : await childDecisionOf(db, { kind: 'application', id: applicationId }, link)
  return {
    ...boardVoteChoicesOf(params),
    directedConditions: (child?.conditions ?? []).map(
      (c) => `${c.precedent ? 'Before issuance: ' : ''}${c.text}`,
    ),
  }
}

function agreed<T>(values: readonly T[], empty: T): T {
  const [first] = values
  if (first === undefined) return empty
  const key = JSON.stringify(first)
  return values.every((v) => JSON.stringify(v) === key) ? first : empty
}

export function mergedVoteChoices(choices: readonly BoardVoteChoices[]): BoardVoteChoices {
  return {
    noMajority: choices.some((c) => c.noMajority),
    votesNeeded: agreed(
      choices.map((c) => c.votesNeeded),
      null,
    ),
    directedConditions: agreed(
      choices.map((c) => c.directedConditions),
      [],
    ),
  }
}

export async function hearingVoteChoices(
  db: DbOrTx,
  applicationIds: readonly string[],
  signal: AbortSignal,
): Promise<BoardVoteChoices | undefined> {
  if (applicationIds.length === 0) return undefined
  const choices: BoardVoteChoices[] = []
  for (const id of applicationIds) choices.push(await boardVoteChoices(db, id, signal))
  return mergedVoteChoices(choices)
}
