import type { Stage } from '@/components/layout/StageStrip'
import { enforcementCaseLifecycle } from '@/features/enforcement/caseLifecycle'
import { arrivingPurposes, isTerminalCategory, targetsOf } from '@/features/enforcement/caseStates'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import type { Lifecycle, LifecycleState } from '@/features/packs/schema'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

export interface CaseStageInput {
  state: string
  category: StateCategory
  stayed: boolean
  violationFound: boolean
  orderIssued: boolean
  inCourt: boolean
  overdue: boolean
  orderPossible?: boolean
}

type Optional = 'order' | 'court' | null

interface PathEntry {
  key: string
  label: string
  optional: Optional
}

interface StagePaths {
  clearedKeys: string[]
  path: PathEntry[]
  cleared: PathEntry[]
  ended: PathEntry[]
}

const STAGE_NAMES_BY_ARRIVAL: ReadonlyMap<MovePurpose, string> = new Map<MovePurpose, string>([
  ['investigate', 'Investigating'],
])

function nameOf(lifecycle: Lifecycle, state: LifecycleState): string {
  const named = arrivingPurposes(lifecycle, state.key).find((p) => STAGE_NAMES_BY_ARRIVAL.has(p))
  return named === undefined ? state.label : (STAGE_NAMES_BY_ARRIVAL.get(named) ?? state.label)
}

function pathsOf(lifecycle: Lifecycle): StagePaths {
  const clearedKeys = targetsOf(lifecycle, ['clear'])
  const orders = targetsOf(lifecycle, ['record_order'])
  const courts = targetsOf(lifecycle, ['court_by_order', 'enter_court'])
  const entry = (s: LifecycleState): PathEntry => ({
    key: s.key,
    label: nameOf(lifecycle, s),
    optional: orders.includes(s.key) ? 'order' : courts.includes(s.key) ? 'court' : null,
  })
  const path = lifecycle.states.filter((s) => !clearedKeys.includes(s.key)).map(entry)
  const clearing = lifecycle.transitions
    .filter((t) => t.purpose === 'clear')
    .flatMap((t) => [t.from].flat())
  const firstClear = path.findIndex((e) => clearing.includes(e.key))
  const cleared = [
    ...path.slice(0, firstClear + 1),
    ...lifecycle.states.filter((s) => clearedKeys.includes(s.key)).map(entry),
  ]
  const ended = lifecycle.states.filter((s) => s.terminal === true).map(entry)
  return { clearedKeys, path, cleared, ended }
}

function stage(entry: PathEntry, status: Stage['status'], overdue = false): Stage {
  return { key: entry.key, label: entry.label, status, overdue }
}

const STAYED: PathEntry = { key: 'stayed', label: 'Stayed', optional: null }

function noViolationStages(input: CaseStageInput, paths: StagePaths): Stage[] {
  const done = isTerminalCategory(input.category)
  const stages = paths.cleared.map((entry, index) =>
    stage(entry, index < paths.cleared.length - 1 || done ? 'done' : 'current'),
  )
  return done ? [...stages, ...paths.ended.map((entry) => stage(entry, 'done'))] : stages
}

function skipped(input: CaseStageInput, entry: PathEntry, path: readonly PathEntry[]): boolean {
  if (entry.optional === null) return false
  if (entry.optional === 'order' && input.orderPossible === false) return true
  const reached = entry.optional === 'order' ? input.orderIssued : input.inCourt
  const rank = (key: string) => path.findIndex((e) => e.key === key)
  return !reached && rank(input.state) > rank(entry.key)
}

function withStay(stages: Stage[]): Stage[] {
  const at = stages.findIndex((s) => s.status === 'current')
  const reached = stages.at(at)
  if (at === -1 || reached === undefined) return stages
  return [
    ...stages.slice(0, at),
    { ...reached, status: 'done', overdue: false },
    stage(STAYED, 'current'),
    ...stages.slice(at + 1),
  ]
}

export function caseStages(input: CaseStageInput): Stage[] {
  const paths = pathsOf(enforcementCaseLifecycle())
  const closed = isTerminalCategory(input.category)
  const cleared = paths.clearedKeys.includes(input.state) || closed
  if (cleared && !input.violationFound) return noViolationStages(input, paths)
  const path = paths.path.filter((entry) => !skipped(input, entry, paths.path))
  const at = path.findIndex((entry) => entry.key === input.state)
  const stages = path.map((entry, index) => {
    if (closed || index < at) return stage(entry, 'done')
    return index === at ? stage(entry, 'current', input.overdue) : stage(entry, 'upcoming')
  })
  return input.stayed && !closed ? withStay(stages) : stages
}
