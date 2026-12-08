import type { Tx } from '@/db/client'
import { withoutDeadlines } from '@/features/lifecycle/facts/deadlineConditions'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { resolveAuthority } from '@/features/lifecycle/steps/vocabulary/authority'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { recordedTransition } from '@/features/lifecycle/versions/recordedMoves'
import { loadPack } from '@/features/packs/loadPack'
import type { FactCondition, Lifecycle, LifecycleTransition } from '@/features/packs/schema'
import { err, ok, type Result } from '@/types/result'

export type GateError = 'not_transmitted' | 'no_request' | 'already_acted'

const NEVER_ABORTED = new AbortController().signal

function eventsIn(cond: FactCondition): string[] {
  if (cond.fact === 'event') return [cond.event]
  return cond.fact === 'atLeast' ? cond.of.flatMap(eventsIn) : []
}

function emittedByStep(lifecycle: Lifecycle, stepType: string): string[] {
  return lifecycle.transitions
    .filter((t) => t.action.type === stepType)
    .flatMap((t) => t.emits ?? [])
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
  const state = stateOf(lifecycle, row.state)
  const facts = await loadFactContext(tx, ref, NEVER_ABORTED, {}, today)
  if (resolveAuthority(state, facts) !== board) return err('not_transmitted')
  const votes = votesOf(lifecycle, row.state, board)
  const transmitted = emittedByStep(lifecycle, 'transmittal')
  const requested = emittedByStep(lifecycle, 'review_request')
  for (const vote of votes) {
    for (const cond of withoutDeadlines(vote.when)) {
      if (evaluateCondition(facts, cond)) continue
      const events = eventsIn(cond)
      if (events.some((e) => transmitted.includes(e))) return err('not_transmitted')
      if (events.some((e) => requested.includes(e))) return err('no_request')
      return err('not_transmitted')
    }
  }
  const pack = loadPack()
  const isVote = (t: LifecycleTransition | undefined) =>
    t?.action.type === 'body_vote' && t.actors.includes(board)
  const acted = (await caseTransitionsFor(tx, ref)).some(
    (r) =>
      isVote(recordedTransition(pack, r)) && r.supersededBy === null && r.supersededAt === null,
  )
  return acted ? err('already_acted') : ok(null)
}
