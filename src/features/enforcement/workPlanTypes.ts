import type { MovePurpose } from '@/features/lifecycle/purposes'
import type { RecipientRole } from '@/features/packs/schema'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'

export type CaseActor = 'town' | 'respondent' | 'appeals' | 'court' | 'counsel'

export type CaseMove = Extract<MovePurpose, 'investigate' | 'resolve' | 'clear' | 'close'>

export const CASE_MOVES: readonly CaseMove[] = ['investigate', 'resolve', 'clear', 'close']

export type CourtStepKind = 'filed_with_clerk' | 'motion_to_enforce' | 'judgment'

export type CaseAction =
  | { kind: 'move'; to: CaseMove }
  | { kind: 'record_finding' }
  | { kind: 'send_notice' }
  | { kind: 'send_cure_notice' }
  | { kind: 'place_hold' }
  | { kind: 'file_civil_action' }
  | { kind: 'record_notice_receipt'; noticeId: string }
  | { kind: 'draft_order' }
  | { kind: 'issue_order'; orderId: string }
  | { kind: 'record_role_check'; orderId: string; role: RecipientRole }
  | { kind: 'list_recipient'; orderId: string; role: RecipientRole }
  | { kind: 'record_service'; orderId: string; recipientId: string | null }
  | { kind: 'record_court_step'; orderId: string; step: CourtStepKind }
  | { kind: 'record_fine_payment'; fineId: string }
  | { kind: 'issue_citation' }
  | { kind: 'record_citation_response'; citationId: string }
  | { kind: 'schedule_citation_hearing'; citationId: string }
  | { kind: 'record_citation_hearing_notice'; hearingId: string }
  | { kind: 'record_citation_hearing'; hearingId: string }
  | { kind: 'record_final_order_notice'; finalOrderId: string }
  | { kind: 'record_remedy_result'; finalOrderId: string }

export type CaseActionKind = CaseAction['kind']

export interface CaseRequirement {
  key: string
  label: string
  done: boolean
  detail: string
  anchor: string
}

export interface CaseRequirementGroup {
  key: string
  title: string
  rows: CaseRequirement[]
}

export interface CaseWarning {
  key: string
  text: string
}

export interface CaseNowStep {
  key: string
  task: string
  ask: string
  actor: CaseActor
  actorName: string | null
  note: string | null
  action: CaseAction | null
  warnings: CaseWarning[]
}

export interface CaseDue {
  key:
    | 'answer'
    | 'judgment_appeal'
    | 'corrective_action'
    | 'cure'
    | 'citation_response'
    | 'citation_hearing_notice'
    | 'citation_appeal'
    | 'citation_remedy'
  label: string
  date: CivilDate
  daysLeft: number
}

export interface CaseWorkPlan {
  state: string
  category: StateCategory
  stayed: boolean
  sentence: string
  now: CaseNowStep | null
  due: CaseDue | null
  remedies: CaseAction[]
  groups: CaseRequirementGroup[]
  moves: CaseMove[]
  heldNote: string | null
}

export function actionKey(action: CaseAction): string {
  switch (action.kind) {
    case 'move':
      return `move:${action.to}`
    case 'record_notice_receipt':
      return `${action.kind}:${action.noticeId}`
    case 'issue_order':
    case 'record_role_check':
    case 'list_recipient':
    case 'record_service':
    case 'record_court_step':
      return `${action.kind}:${action.orderId}`
    case 'record_fine_payment':
      return `${action.kind}:${action.fineId}`
    case 'record_citation_response':
    case 'schedule_citation_hearing':
      return `${action.kind}:${action.citationId}`
    case 'record_citation_hearing_notice':
    case 'record_citation_hearing':
      return `${action.kind}:${action.hearingId}`
    case 'record_final_order_notice':
    case 'record_remedy_result':
      return `${action.kind}:${action.finalOrderId}`
    case 'record_finding':
    case 'send_notice':
    case 'send_cure_notice':
    case 'place_hold':
    case 'file_civil_action':
    case 'draft_order':
    case 'issue_citation':
      return action.kind
  }
}

export function hostedActions(plan: CaseWorkPlan): ReadonlySet<string> {
  const action = plan.now?.action ?? null
  return new Set(action === null ? [] : [actionKey(action)])
}

export const NO_HOSTED: ReadonlySet<string> = new Set()
