import type { DbOrTx } from '@/db/client'
import type { DecisionCondition } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { conditionsOf } from '@/features/lifecycle/steps/bodyVoteRules'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { type CaseTransitionRow, caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { loadPack } from '@/features/packs/loadPack'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export interface FiredMove {
  transitionKey: string
  moveId: string
  dueOn: CivilDate
  firedOn: CivilDate
  effectiveOn: CivilDate
}

const isLive = (row: CaseTransitionRow) => row.supersededBy === null && row.supersededAt === null

function laterThan(a: CaseTransitionRow, b: CaseTransitionRow): boolean {
  if (a.effectiveOn !== b.effectiveOn) return a.effectiveOn > b.effectiveOn
  return a.seq > b.seq
}

async function pinnedOf(
  db: DbOrTx,
  ref: CaseRef,
): Promise<{ lifecycle: Lifecycle; state: string; rows: CaseTransitionRow[] } | null> {
  const row = await loadCaseRow(db, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return null
  return {
    lifecycle: pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion),
    state: row.state,
    rows: (await caseTransitionsFor(db, ref)).filter(isLive),
  }
}

function transitionOf(lifecycle: Lifecycle, key: string): LifecycleTransition | undefined {
  return lifecycle.transitions.find((t) => t.key === key)
}

export async function firedMoveOf(db: DbOrTx, ref: CaseRef): Promise<FiredMove | null> {
  const pinned = await pinnedOf(db, ref)
  if (pinned === null) return null
  const entered = pinned.rows
    .filter(
      (r) =>
        r.toState === pinned.state &&
        transitionOf(pinned.lifecycle, r.transitionKey)?.operationOfLaw !== undefined,
    )
    .at(-1)
  if (entered === undefined) return null
  const payload = entered.payload as Record<string, unknown>
  return {
    transitionKey: entered.transitionKey,
    moveId: entered.id,
    dueOn: String(payload.due_on) as CivilDate,
    firedOn: (entered.firedOn ?? String(payload.fired_on)) as CivilDate,
    effectiveOn: entered.effectiveOn as CivilDate,
  }
}

export async function operativeDecisionMove(
  db: DbOrTx,
  ref: CaseRef,
): Promise<CaseTransitionRow | null> {
  const pinned = await pinnedOf(db, ref)
  if (pinned === null) return null
  const deciding = pinned.rows.filter((r) =>
    (transitionOf(pinned.lifecycle, r.transitionKey)?.effects ?? []).some(
      (e) => e.type === 'add_decision_node',
    ),
  )
  return deciding.reduce<CaseTransitionRow | null>(
    (best, r) => (best === null || laterThan(r, best) ? r : best),
    null,
  )
}

function selectedEvents(transition: LifecycleTransition, outcome: string | null): string[] {
  const entries = transition.operationOfLaw?.select ?? []
  return entries
    .filter((entry) => entry.outcome === outcome)
    .flatMap((entry) => [entry.when].flat())
    .flatMap((cond) => (cond.fact === 'event' && cond.occurred ? [cond.event] : []))
}

function emittedBy(transition: LifecycleTransition, outcome: string | null): string[] {
  const byOutcome = Object.entries(transition.outcomeEmits ?? {})
    .filter(([key]) => key === outcome)
    .flatMap(([, events]) => events)
  return [...(transition.emits ?? []), ...byOutcome]
}

export async function conditionsInForce(
  db: DbOrTx,
  applicationId: string,
): Promise<DecisionCondition[]> {
  const ref = { kind: 'application', id: applicationId } as const
  const pinned = await pinnedOf(db, ref)
  const decision = await operativeDecisionMove(db, ref)
  if (pinned === null || decision === null) return []
  const own = transitionOf(pinned.lifecycle, decision.transitionKey)
  if (own === undefined) return []
  if (own.operationOfLaw === undefined) {
    return conditionsOf((decision.payload as Record<string, unknown>).conditions)
  }
  const wanted = selectedEvents(own, decision.outcome)
  const source = pinned.rows
    .filter((r) => {
      const t = transitionOf(pinned.lifecycle, r.transitionKey)
      return t !== undefined && emittedBy(t, r.outcome).some((e) => wanted.includes(e))
    })
    .at(-1)
  return conditionsOf((source?.payload as Record<string, unknown> | undefined)?.conditions)
}
