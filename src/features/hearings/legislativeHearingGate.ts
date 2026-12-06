import type { Tx } from '@/db/client'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { loadPack } from '@/features/packs/loadPack'
import type { FactCondition, Lifecycle, LifecycleTransition } from '@/features/packs/schema'
import { err, ok, type Result } from '@/types/result'

export type GateError = 'not_transmitted' | 'no_request' | 'already_acted'

const NEVER_ABORTED = new AbortController().signal

function mentionsDeadline(cond: FactCondition): boolean {
  if (cond.fact === 'clockDeadline') return true
  return cond.fact === 'atLeast' && cond.of.some(mentionsDeadline)
}

function eventsIn(cond: FactCondition): string[] {
  if (cond.fact === 'event') return [cond.event]
  return cond.fact === 'atLeast' ? cond.of.flatMap(eventsIn) : []
}

function emittedByStep(lifecycle: Lifecycle, stepType: string): string[] {
  return lifecycle.transitions
    .filter((t) => t.action.type === stepType)
    .flatMap((t) => t.emits ?? [])
}

function whenOf(transition: LifecycleTransition): FactCondition[] {
  if (transition.when === undefined) return []
  return Array.isArray(transition.when) ? transition.when : [transition.when]
}

function votesOf(lifecycle: Lifecycle, state: string, board: string): LifecycleTransition[] {
  return lifecycle.transitions.filter(
    (t) =>
      t.action.type === 'body_vote' &&
      t.actors.includes(board) &&
      (Array.isArray(t.from) ? t.from : [t.from]).includes(state),
  )
}

export async function runnerHearingGate(
  tx: Tx,
  applicationId: string,
  board: string,
  today: Date,
): Promise<Result<null, GateError> | null> {
  const ref = { kind: 'application', id: applicationId } as const
  const row = await loadCaseRow(tx, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return null
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  if (stateOf(lifecycle, row.state).authority !== board) return err('not_transmitted')
  const votes = votesOf(lifecycle, row.state, board)
  const facts = await loadFactContext(tx, ref, NEVER_ABORTED, {}, today)
  const transmitted = emittedByStep(lifecycle, 'transmittal')
  const requested = emittedByStep(lifecycle, 'review_request')
  for (const vote of votes) {
    for (const cond of whenOf(vote).filter((c) => !mentionsDeadline(c))) {
      if (evaluateCondition(facts, cond)) continue
      const events = eventsIn(cond)
      if (events.some((e) => transmitted.includes(e))) return err('not_transmitted')
      if (events.some((e) => requested.includes(e))) return err('no_request')
      return err('not_transmitted')
    }
  }
  const voteKeys = new Set(
    lifecycle.transitions
      .filter((t) => t.action.type === 'body_vote' && t.actors.includes(board))
      .map((t) => t.key),
  )
  const acted = (await caseTransitionsFor(tx, ref)).some(
    (r) => voteKeys.has(r.transitionKey) && r.supersededBy === null && r.supersededAt === null,
  )
  return acted ? err('already_acted') : ok(null)
}
