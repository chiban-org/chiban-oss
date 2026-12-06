import type { BoardPanelData } from '@/features/boards/panelData'
import type { GateResult } from '@/features/gates/evaluateGates'
import type { ClosureFacts } from '../requirementRows'
import type { StaffApplicationView } from '../staffApplicationView'

export type PlanBoard = Pick<
  BoardPanelData,
  | 'boardKind'
  | 'acceptance'
  | 'boardName'
  | 'missingBoard'
  | 'acceptanceMeetingId'
  | 'acceptanceDate'
  | 'acceptanceText'
  | 'meetings'
  | 'today'
>

export type PlanActor = 'town' | 'applicant' | 'reviewers' | 'board' | 'inspector'

export type PlanAction =
  | { kind: 'assign_reviewer' }
  | { kind: 'mark_complete' }
  | { kind: 'record_code_edition' }
  | { kind: 'record_regional_impact' }
  | { kind: 'record_payment' }
  | { kind: 'set_board_meeting' }
  | { kind: 'record_board_vote' }
  | { kind: 'record_board_regional_impact' }
  | { kind: 'open_abutter_list' }
  | { kind: 'record_inspection_result' }
  | { kind: 'take_inspection_request'; reinspect?: string }
  | { kind: 'issue_certificate' }
  | { kind: 'record_license_check' }
  | { kind: 'move'; transitionKey: string; ends?: boolean }

export type ClosureStage = 'none' | 'open' | 'failed' | 'passed'

export type PlanActionKind = PlanAction['kind']

export interface Requirement {
  key: string
  label: string
  done: boolean
  detail: string
  task: string
  actor: PlanActor
  anchor: string
  action: PlanAction | null
  gate: GateResult | null
}

export interface RequirementGroup {
  transitionKey?: string
  title: string
  rows: Requirement[]
}

export interface InspectionStep {
  task: string
  note: string
  sentence: string
}

export interface PlanWarning {
  key: string
  text: string
}

export interface NowStep {
  key: string
  task: string
  actor: PlanActor
  note: string | null
  action: PlanAction | null
  secondary: PlanAction[]
  warnings: PlanWarning[]
}

export interface PlanEnding {
  transitionKey: string
  task: string
}

export interface WorkPlan {
  state: string
  sentence: string
  now: NowStep | null
  groups: RequirementGroup[]
  endings?: PlanEnding[]
}

export function addWarning(plan: WorkPlan, warning: PlanWarning): WorkPlan {
  if (plan.now === null) return plan
  return { ...plan, now: { ...plan.now, warnings: [...plan.now.warnings, warning] } }
}

export function hostedActions(plan: WorkPlan): Set<PlanActionKind> {
  const rows = plan.groups.flatMap((g) => g.rows).filter((r) => !r.done)
  const actions = [plan.now?.action ?? null, ...rows.map((r) => r.action)]
  return new Set(actions.filter((a) => a !== null && a.kind !== 'move').map((a) => a.kind))
}

export type MoveHost = 'do-this-now' | 'requirements' | 'more-actions'

function moveKeyOf(action: PlanAction | null): string | null {
  return action?.kind === 'move' ? action.transitionKey : null
}

export function hostedMoves(plan: WorkPlan): Map<string, MoveHost> {
  const hosts = new Map<string, MoveHost>()
  for (const e of plan.endings ?? []) hosts.set(e.transitionKey, 'more-actions')
  for (const row of plan.groups.flatMap((g) => g.rows).filter((r) => !r.done)) {
    const key = moveKeyOf(row.action)
    if (key !== null) hosts.set(key, 'requirements')
  }
  const now = plan.now === null ? [] : [plan.now.action, ...plan.now.secondary]
  for (const action of now) {
    const key = moveKeyOf(action)
    if (key !== null) hosts.set(key, 'do-this-now')
  }
  return hosts
}

export type PlanView = Pick<
  StaffApplicationView,
  | 'state'
  | 'isBuildingPermit'
  | 'classification'
  | 'completedDate'
  | 'nextTransitions'
  | 'allowedMoves'
  | 'gates'
  | 'gatesAhead'
  | 'allowsDirectIssue'
  | 'clocks'
  | 'regionalImpact'
  | 'heldParcel'
>

export interface WorkPlanExtras {
  reviewers: number
  abilities: ReadonlySet<PlanActionKind>
  responsible: string | null
  inspection?: InspectionStep | null
  closure?: ClosureFacts
  lateAppeal?: string | null
}
