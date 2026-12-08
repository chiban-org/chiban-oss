import { EFFECT_PARAMS } from '@/features/lifecycle/effects/params'
import type { Lifecycle, LifecycleTransition } from './lifecycle'
import type { PackManifestData } from './manifest'

const PARENT_MOVES = ['reverse_parent', 'remand_parent', 'supersede_parent', 'move_parent'] as const
const REOPENING_MOVES = [
  'reverse_parent',
  'remand_parent',
  'supersede_parent',
  'move_parent',
] as const

interface Targeted {
  at: string
  effect: string
  link: string
  transition: string
  kind: string | null
}

const PARENT_STEP_TYPES: readonly string[] = ['staff_action', 'court_ruling']
const MOVE_PARENT_STEP_TYPES: readonly string[] = ['staff_action']

function stepIssue(t: Targeted, life: Lifecycle, target: LifecycleTransition): string[] {
  const fired = `lifecycle ${life.key}@${life.version}: transition ${target.key} is fired by`
  if (t.effect === 'move_parent') {
    return MOVE_PARENT_STEP_TYPES.includes(target.action.type)
      ? []
      : [`${fired} move_parent but its step type is ${target.action.type}`]
  }
  if (!(PARENT_MOVES as readonly string[]).includes(t.effect)) return []
  return PARENT_STEP_TYPES.includes(target.action.type)
    ? []
    : [`${fired} a child effect but its step type is ${target.action.type}`]
}

function targetedMoves(m: PackManifestData): Targeted[] {
  const kinds = new Map((m.linkKinds ?? []).map((k) => [k.key, k]))
  return (m.lifecycles ?? []).flatMap((l) =>
    l.transitions.flatMap((t) =>
      (t.effects ?? []).flatMap((e) => {
        const parsed = EFFECT_PARAMS[e.type].safeParse(e)
        if (!parsed.success || typeof e.transition !== 'string' || typeof e.link !== 'string') {
          return []
        }
        const link = kinds.get(e.link)
        const kind =
          link === undefined
            ? null
            : e.type === 'close_related'
              ? e.direction === 'incoming'
                ? link.from
                : link.to
              : link.to
        return [
          {
            at: `lifecycle ${l.key}@${l.version}: transition ${t.key} effect ${e.type}`,
            effect: e.type,
            link: e.link,
            transition: e.transition,
            kind,
          },
        ]
      }),
    ),
  )
}

export function reopeningFiredByLinks(m: PackManifestData): ReadonlySet<string> {
  const kinds = new Map((m.linkKinds ?? []).map((k) => [k.key, k]))
  return new Set(
    targetedMoves(m)
      .filter(
        (t) =>
          (REOPENING_MOVES as readonly string[]).includes(t.effect) &&
          kinds.get(t.link)?.mayReopen === true,
      )
      .map((t) => t.transition),
  )
}

function declaring(
  m: PackManifestData,
  kind: string,
  key: string,
): [Lifecycle, LifecycleTransition][] {
  return (m.lifecycles ?? [])
    .filter((l) => l.caseKind === kind)
    .flatMap((l) =>
      l.transitions
        .filter((t) => t.key === key)
        .map((t): [Lifecycle, LifecycleTransition] => [l, t]),
    )
}

interface ReopenThrough {
  m: PackManifestData
  l: Lifecycle
  t: LifecycleTransition
  kinds: ReadonlyMap<string, { to: string; mayReopen?: true }>
}

function reopenIssuesOf(scope: ReopenThrough): string[] {
  const { m, l, t, kinds } = scope
  return (t.effects ?? []).flatMap((e) => {
    if (e.type !== 'move_parent' || typeof e.link !== 'string') return []
    const link = kinds.get(e.link)
    if (link === undefined || link.mayReopen === true) return []
    const reopening = declaring(m, link.to, String(e.transition)).some(
      ([, x]) => x.reopens === true,
    )
    return reopening
      ? [
          `lifecycle ${l.key}@${l.version}: transition ${t.key}: move_parent reopens ${link.to} through ${e.link}, which may not reopen`,
        ]
      : []
  })
}

function reopenThroughIssues(m: PackManifestData): string[] {
  const kinds = new Map((m.linkKinds ?? []).map((k) => [k.key, k]))
  return (m.lifecycles ?? []).flatMap((l) =>
    l.transitions.flatMap((t) => reopenIssuesOf({ m, l, t, kinds })),
  )
}

export function lifecycleParentIssues(m: PackManifestData): string[] {
  const kinds = new Set((m.linkKinds ?? []).map((k) => k.key))
  const holds = new Set((m.holdKinds ?? []).map((k) => k.key))
  const targeted = targetedMoves(m)
  const own = (m.lifecycles ?? []).flatMap((l) =>
    l.transitions.flatMap((t) =>
      (t.effects ?? [])
        .filter((e) => e.type === 'suspend_parent' || e.type === 'resume_parent')
        .flatMap((e) => [
          ...(holds.has(String(e.holdKind))
            ? []
            : [
                `lifecycle ${l.key}@${l.version}: transition ${t.key} effect ${e.type} names holdKind ${String(e.holdKind)}, which the pack does not declare`,
              ]),
          ...(kinds.has(String(e.link))
            ? []
            : [
                `lifecycle ${l.key}@${l.version}: transition ${t.key} effect ${e.type} names link ${String(e.link)}, which the pack does not declare`,
              ]),
        ]),
    ),
  )
  const moves = targeted.flatMap((t) => {
    if (!kinds.has(t.link)) return [`${t.at} names link ${t.link}, which the pack does not declare`]
    if (t.kind === null) return []
    const found = declaring(m, t.kind, t.transition)
    if (found.length === 0) {
      return [
        `${t.at} names transition ${t.transition}, which no lifecycle of kind ${t.kind} declares`,
      ]
    }
    return found.flatMap(([life, target]) => stepIssue(t, life, target))
  })
  return [...own, ...moves, ...reopenThroughIssues(m)]
}
