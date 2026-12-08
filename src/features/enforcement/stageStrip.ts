import type { Stage } from '@/components/layout/StageStrip'
import type { EnforcementStatus } from '@/db/schema'
import { CASE_STATUS_LABELS } from '@/features/enforcement/labels'
import { type StateCategory, TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'

export interface CaseStageInput {
  status: EnforcementStatus
  category: StateCategory
  stayed: boolean
  violationFound: boolean
  orderIssued: boolean
  inCourt: boolean
  overdue: boolean
  orderPossible?: boolean
}

type Optional = 'order' | 'court' | null

const PATH: readonly { key: EnforcementStatus; optional: Optional }[] = [
  { key: 'intake', optional: null },
  { key: 'investigating', optional: null },
  { key: 'violation_found', optional: null },
  { key: 'order_issued', optional: 'order' },
  { key: 'in_court', optional: 'court' },
  { key: 'resolved', optional: null },
  { key: 'closed', optional: null },
]

const CLEARED_PATH: readonly EnforcementStatus[] = ['intake', 'investigating', 'no_violation']
const ENDED: EnforcementStatus = 'closed'

const NAMES = new Map<string, string>([
  ...Object.entries(CASE_STATUS_LABELS),
  ['investigating', 'Investigating'],
])

function stage(key: string, status: Stage['status'], overdue = false): Stage {
  return { key, label: NAMES.get(key) ?? 'Stayed', status, overdue }
}

function rank(key: string): number {
  return PATH.findIndex((entry) => entry.key === key)
}

function ended(input: CaseStageInput): boolean {
  return (TERMINAL_CATEGORIES as readonly string[]).includes(input.category)
}

function noViolationStages(input: CaseStageInput): Stage[] {
  const done = ended(input)
  const stages = CLEARED_PATH.map((key, index) =>
    stage(key, index < CLEARED_PATH.length - 1 || done ? 'done' : 'current'),
  )
  return done ? [...stages, stage(ENDED, 'done')] : stages
}

function skipped(input: CaseStageInput, entry: (typeof PATH)[number]): boolean {
  if (entry.optional === null) return false
  if (entry.optional === 'order' && input.orderPossible === false) return true
  const reached = entry.optional === 'order' ? input.orderIssued : input.inCourt
  return !reached && rank(input.status) > rank(entry.key)
}

function withStay(stages: Stage[]): Stage[] {
  const at = stages.findIndex((s) => s.status === 'current')
  const reached = stages.at(at)
  if (at === -1 || reached === undefined) return stages
  return [
    ...stages.slice(0, at),
    { ...reached, status: 'done', overdue: false },
    stage('stayed', 'current'),
    ...stages.slice(at + 1),
  ]
}

export function caseStages(input: CaseStageInput): Stage[] {
  const cleared = input.category === 'decided' || ended(input)
  if (cleared && !input.violationFound) return noViolationStages(input)
  const path = PATH.filter((entry) => !skipped(input, entry)).map((entry) => entry.key)
  const at = path.indexOf(input.status)
  const closed = ended(input)
  const stages = path.map((s, index) => {
    if (closed || index < at) return stage(s, 'done')
    return index === at ? stage(s, 'current', input.overdue) : stage(s, 'upcoming')
  })
  return input.stayed && !closed ? withStay(stages) : stages
}
