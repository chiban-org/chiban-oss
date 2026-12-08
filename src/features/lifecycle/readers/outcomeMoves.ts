import type { DbOrTx } from '@/db/client'
import type { DecisionCondition } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { boardOfApplication } from '@/features/boards/boardOf'
import { legislativeBoardOf } from '@/features/boards/legislativeBoard'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { conditionsOf } from '@/features/lifecycle/steps/bodyVoteRules'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { type CaseTransitionRow, caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { enteredStateIn, recordedTransition } from '@/features/lifecycle/versions/recordedMoves'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema'
import { DECISION_OUTCOMES } from '@/features/packs/schema/factConditions'
import type { LatestDecision } from '@/features/parcels/boardOutcomes'
import { lowerFirst, words } from '@/lib/words'
import type { CivilDate } from '@/types/civilDate'
import { outcomeText } from './publicText'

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

export interface LiveMoves {
  pack: Pack
  lifecycle: Lifecycle
  state: string
  rows: CaseTransitionRow[]
}

export async function liveMovesOf(db: DbOrTx, ref: CaseRef): Promise<LiveMoves | null> {
  const row = await loadCaseRow(db, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return null
  const pack = loadPack()
  return {
    pack,
    lifecycle: pinnedLifecycle(pack, row.lifecycleKey, row.lifecycleVersion),
    state: row.state,
    rows: (await caseTransitionsFor(db, ref)).filter(isLive),
  }
}

export function transitionOf(
  live: LiveMoves,
  row: CaseTransitionRow,
): LifecycleTransition | undefined {
  return recordedTransition(live.pack, row)
}

function enteredStateOf(live: LiveMoves, row: CaseTransitionRow): string | null {
  return enteredStateIn(live.pack, row, live.lifecycle.version)
}

export async function firedMoveOf(db: DbOrTx, ref: CaseRef): Promise<FiredMove | null> {
  const pinned = await liveMovesOf(db, ref)
  if (pinned === null) return null
  const entered = pinned.rows
    .filter(
      (r) =>
        enteredStateOf(pinned, r) === pinned.state &&
        transitionOf(pinned, r)?.operationOfLaw !== undefined,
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

export interface OperativeDecision {
  move: CaseTransitionRow
  transition: LifecycleTransition
  live: LiveMoves
}

export async function operativeDecisionOf(
  db: DbOrTx,
  ref: CaseRef,
): Promise<OperativeDecision | null> {
  const live = await liveMovesOf(db, ref)
  if (live === null) return null
  const deciding = live.rows.filter((r) =>
    (transitionOf(live, r)?.effects ?? []).some((e) => e.type === 'add_decision_node'),
  )
  const move = deciding.reduce<CaseTransitionRow | null>(
    (best, r) => (best === null || laterThan(r, best) ? r : best),
    null,
  )
  const transition = move === null ? undefined : transitionOf(live, move)
  return move === null || transition === undefined ? null : { move, transition, live }
}

export async function operativeDecisionMove(
  db: DbOrTx,
  ref: CaseRef,
): Promise<CaseTransitionRow | null> {
  return (await operativeDecisionOf(db, ref))?.move ?? null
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

function numbered(conditions: DecisionCondition[]): DecisionCondition[] {
  return conditions.map((c, index) => ({ ...c, code: `C${index + 1}` }))
}

function conditionsOfDecision(found: OperativeDecision): DecisionCondition[] {
  return numbered(conditionsOfRecorded(found))
}

function conditionsOfRecorded(found: OperativeDecision): DecisionCondition[] {
  const { move, transition, live } = found
  if (transition.operationOfLaw === undefined) {
    return conditionsOf((move.payload as Record<string, unknown>).conditions)
  }
  const wanted = selectedEvents(transition, move.outcome)
  const source = live.rows
    .filter((r) => {
      const t = transitionOf(live, r)
      return t !== undefined && emittedBy(t, r.outcome).some((e) => wanted.includes(e))
    })
    .at(-1)
  return conditionsOf((source?.payload as Record<string, unknown> | undefined)?.conditions)
}

function amendingMoves(pack: Pack, caseKind: Lifecycle['caseKind']): ReadonlySet<string> {
  const reaching = new Set(
    (pack.linkKinds ?? []).filter((k) => k.to === caseKind).map((k) => k.key),
  )
  return new Set(
    (pack.lifecycles ?? []).flatMap((l) =>
      l.transitions.flatMap((t) =>
        (t.effects ?? [])
          .filter((e) => e.type === 'amend_parent_conditions' && reaching.has(String(e.link)))
          .map((e) => String(e.transition)),
      ),
    ),
  )
}

function latestAmendment(found: OperativeDecision): CaseTransitionRow | null {
  const amending = amendingMoves(found.live.pack, found.live.lifecycle.caseKind)
  return found.live.rows
    .filter((r) => amending.has(r.transitionKey) && laterThan(r, found.move))
    .reduce<CaseTransitionRow | null>(
      (best, r) => (best === null || laterThan(r, best) ? r : best),
      null,
    )
}

export async function conditionsInForce(
  db: DbOrTx,
  applicationId: string,
): Promise<DecisionCondition[]> {
  const found = await operativeDecisionOf(db, { kind: 'application', id: applicationId })
  if (found === null) return []
  const amended = latestAmendment(found)
  if (amended === null) return conditionsOfDecision(found)
  return numbered(conditionsOf((amended.payload as Record<string, unknown>).conditions))
}

function decisionNodeKind(transition: LifecycleTransition): string | null {
  const effect = (transition.effects ?? []).find((e) => e.type === 'add_decision_node')
  return typeof effect?.kind === 'string' ? effect.kind : null
}

function bodyLabel(found: OperativeDecision, outcome: string): string {
  const { move, transition, live } = found
  const base = outcomeText(transition.outcomeLabels, outcome) ?? words(outcome)
  const entered = live.lifecycle.states.find((st) => st.key === enteredStateOf(live, move))
  return entered?.portalLabel === undefined ? base : `${entered.portalLabel}: ${lowerFirst(base)}`
}

async function boardKindOf(applicationId: string, db: DbOrTx, nodeKind: string | null) {
  const app = await loadApplicationContext(db, applicationId, new AbortController().signal)
  if (app === null) return null
  if (nodeKind === 'legislative_decision') return legislativeBoardOf(app)
  return nodeKind === 'planning_decision' ? boardOfApplication(app) : null
}

export async function latestBodyOutcomes(
  db: DbOrTx,
  applicationIds: readonly string[],
): Promise<Map<string, LatestDecision>> {
  const out = new Map<string, LatestDecision>()
  for (const id of applicationIds) {
    const found = await operativeDecisionOf(db, { kind: 'application', id })
    const outcome = DECISION_OUTCOMES.find((o) => o === found?.move.outcome)
    if (found === null || outcome === undefined) continue
    const boardKind = await boardKindOf(id, db, decisionNodeKind(found.transition))
    if (boardKind === null) continue
    out.set(id, {
      applicationId: id,
      outcome,
      boardKind,
      votedOn: found.move.effectiveOn as CivilDate,
      filedOn: null,
      conditions: conditionsOfDecision(found),
      label: bodyLabel(found, outcome),
    })
  }
  return out
}
