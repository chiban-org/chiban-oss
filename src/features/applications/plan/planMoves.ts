import type { GateResult } from '@/features/gates/evaluateGates'
import { gateDetail } from '@/features/gates/gateDetail'
import type { BlockedMove } from '@/features/lifecycle/blockedMoves'
import type { AvailableMove } from '@/features/lifecycle/runner/types'
import { loadPack } from '@/features/packs/loadPack'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { RESERVED_ACTORS } from '@/features/packs/schema/lifecycle'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'
import type {
  NowStep,
  PlanAction,
  PlanActionKind,
  PlanActor,
  Requirement,
  RequirementGroup,
} from '../workPlanTypes'
import { actorOfMove, completes, taskOfMove } from './moveWords'

export interface PlanMovesView {
  available: AvailableMove[]
  blocked: BlockedMove[]
  gates: Map<string, GateResult[]>
  lifecycle?: Lifecycle
  abilities?: ReadonlySet<PlanActionKind>
  boardKind?: string | null
  boardPlan?: boolean
  closesOn?: string
}

export const NOT_YOUR_MOVE = 'Your role cannot make this move.'

function endsCase(t: LifecycleTransition | undefined, lifecycle: Lifecycle | undefined): boolean {
  if (t?.to === undefined || lifecycle === undefined) return false
  const targets = typeof t.to === 'string' ? [t.to] : Object.values(t.to)
  const terminal: readonly string[] = TERMINAL_CATEGORIES
  return targets.every((key) =>
    terminal.includes(lifecycle.states.find((s) => s.key === key)?.category ?? ''),
  )
}

function actionOf(
  t: LifecycleTransition | undefined,
  key: string,
  view: PlanMovesView,
): PlanAction | null {
  const move: PlanAction = endsCase(t, view.lifecycle)
    ? { kind: 'move', transitionKey: key, ends: true }
    : { kind: 'move', transitionKey: key }
  const abilities = view.abilities
  if (abilities === undefined) return move
  if (t?.purpose === 'complete')
    return abilities.has('mark_complete') ? { kind: 'mark_complete' } : null
  if (t?.purpose === 'close' && view.closesOn === 'certificate_of_occupancy') {
    return abilities.has('issue_certificate') ? { kind: 'issue_certificate' } : move
  }
  return move
}

function reasonsOf(key: string, view: PlanMovesView): string {
  const own = view.blocked.find((b) => b.transitionKey === key)?.reasons ?? []
  const gated = (view.gates.get(key) ?? []).flatMap((g) =>
    g.effective === 'blocked' && g.outcome.status !== 'pass'
      ? [gateDetail(g.label, g.outcome.reason)]
      : [],
  )
  return [...new Set([...own, ...gated])].join(' ')
}

export function moveRow(
  key: string,
  label: string,
  view: PlanMovesView,
  allowed: boolean,
): Requirement {
  const t = view.lifecycle?.transitions.find((x) => x.key === key)
  const complete = completes(t)
  return {
    key: `move:${key}`,
    label: complete ? 'Marked complete' : label,
    done: false,
    detail: allowed ? reasonsOf(key, view) : NOT_YOUR_MOVE,
    task: taskOfMove(t, label, view),
    actor: actorOfMove(t),
    anchor: 'case-moves',
    action: allowed ? actionOf(t, key, view) : null,
    gate: null,
  }
}

export function planMoves(view: PlanMovesView): Requirement[] {
  const order = (view.lifecycle?.transitions ?? []).map((t) => t.key)
  const rank = (key: string) => order.indexOf(key)
  return [...view.available]
    .sort((a, b) => rank(a.transitionKey) - rank(b.transitionKey))
    .map((m) => moveRow(m.transitionKey, m.label, view, true))
}

interface Substeps {
  list: readonly { key: string; label: string }[]
  current: string | null
}

function stepFrom(row: Requirement): NowStep {
  return {
    key: row.key,
    task: row.task,
    actor: row.actor,
    note: row.detail === '' ? null : row.detail,
    action: row.action,
    secondary: [],
    warnings: [],
  }
}

export function nowStep(
  plan: { groups: readonly RequirementGroup[]; moves: readonly Requirement[] },
  substeps: Substeps,
): NowStep | null {
  const undone = plan.groups.flatMap((g) => g.rows).find((r) => !r.done)
  if (undone !== undefined) return stepFrom(undone)
  const at = substeps.list.findIndex((s) => s.key === substeps.current)
  const next = at < 0 ? undefined : substeps.list[at + 1]
  if (next !== undefined) {
    return {
      key: `substep:${next.key}`,
      task: next.label,
      actor: 'town',
      note: null,
      action: null,
      secondary: [],
      warnings: [],
    }
  }
  const move = plan.moves[0]
  return move === undefined ? null : stepFrom(move)
}
