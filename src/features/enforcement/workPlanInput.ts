import type {
  EnforcementStatus,
  enforcementFines,
  enforcementOrders,
  orderCourtSteps,
  violationFindings,
  violationNotices,
} from '@/db/schema'
import type { CasePlanCitation } from '@/features/citations/citationPlan'
import type { SubjectDue } from '@/features/clocks/subjectDue'
import type { CasePlanCure } from '@/features/enforcement/cureRules'
import type { MotionBlock } from '@/features/enforcement/motionGate'
import type { ServiceStatus } from '@/features/enforcement/serviceStatus'
import type { StayState } from '@/features/enforcement/stay'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import type { CeaseAndDesistRule, RecipientRole } from '@/features/packs/schema'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { orderAvailableForFindings } from './orderAvailability'
import type { CaseActionKind } from './workPlanTypes'

type OrderRow = typeof enforcementOrders.$inferSelect
type StepRow = typeof orderCourtSteps.$inferSelect

export interface CasePlanOrder {
  row: Pick<
    OrderRow,
    | 'id'
    | 'number'
    | 'status'
    | 'issuedOn'
    | 'correctiveAction'
    | 'correctiveDeadline'
    | 'findingIds'
  >
  rule: Pick<CeaseAndDesistRule, 'recipientRoles' | 'ownerRoles'>
  status: Pick<ServiceStatus, 'missing' | 'servedOn'>
  service: { recipients: readonly { id: string; role: RecipientRole; name: string }[] }
  steps: readonly Pick<StepRow, 'kind' | 'occurredOn' | 'judgmentOutcome'>[]
  gate: { open: true } | { open: false; blocks: MotionBlock[] }
  answerDues: readonly { name: string; due: Pick<SubjectDue, 'due'>; answeredOn: string | null }[]
  appealDue: Pick<SubjectDue, 'due'> | null
}

export interface CasePlanInput {
  staff: { row: { status: EnforcementStatus; stateCategory: StateCategory } }
  offers: readonly MovePurpose[]
  arrivals: readonly MovePurpose[]
  today: CivilDate
  stay: Pick<StayState, 'stayed' | 'reason'>
  banner: string | null
  findings: readonly (Pick<typeof violationFindings.$inferSelect, 'id' | 'status'> &
    Partial<Pick<typeof violationFindings.$inferSelect, 'provisionKind'>>)[]
  notices: readonly (Pick<typeof violationNotices.$inferSelect, 'id' | 'receivedOn'> &
    Partial<Pick<typeof violationNotices.$inferSelect, 'correctBy'>>)[]
  orders: readonly CasePlanOrder[]
  fines: readonly {
    row: Pick<typeof enforcementFines.$inferSelect, 'id'> &
      Partial<Pick<typeof enforcementFines.$inferSelect, 'citationId'>>
    dueCents: number
  }[]
  referrals: readonly { outcomes: readonly { kind: string }[] }[]
  cure?: CasePlanCure | null
  citation?: CasePlanCitation | null
}

export interface CasePlanExtras {
  abilities: ReadonlySet<CaseActionKind>
  responsible: string | null
}

export const NOT_LIVE_ORDER: readonly OrderRow['status'][] = [
  'draft',
  'annulled',
  'withdrawn',
  'complied',
]

export function liveOrders(input: CasePlanInput): CasePlanOrder[] {
  return input.orders.filter((o) => !NOT_LIVE_ORDER.includes(o.row.status))
}

export function liveOrder(input: CasePlanInput): CasePlanOrder | null {
  const live = liveOrders(input)
  return live.find((o) => stepOf(o, 'judgment') === null) ?? live[0] ?? null
}

export function courtWithoutOrder(input: CasePlanInput): boolean {
  return (
    courtStanding(input) && liveOrder(input) === null && !orderAvailableForFindings(input.findings)
  )
}

const COUNSEL_DECIDED: readonly string[] = [
  'judgment_for_town',
  'judgment_for_respondent',
  'settled',
  'dismissed',
  'withdrawn',
]

export type CounselState = 'none' | 'open' | 'won' | 'ended'

export function counselState(input: CasePlanInput): CounselState {
  if (input.referrals.length === 0) return 'none'
  const latest = input.referrals.map((r) => r.outcomes.at(-1)?.kind ?? '')
  if (latest.some((kind) => !COUNSEL_DECIDED.includes(kind))) return 'open'
  return latest.includes('judgment_for_town') ? 'won' : 'ended'
}

export function unservedFor(order: CasePlanOrder, role: RecipientRole) {
  const roles = role === order.rule.ownerRoles[0] ? order.rule.ownerRoles : [role]
  return order.service.recipients.filter(
    (r) => roles.includes(r.role) && order.status.servedOn[r.id] === undefined,
  )
}

export type FindingStanding = 'open' | 'corrected' | 'withdrawn' | 'none'

export function findingStanding(input: Pick<CasePlanInput, 'findings'>): FindingStanding {
  const statuses = input.findings.map((f) => f.status)
  if (statuses.length === 0) return 'none'
  if (statuses.includes('open')) return 'open'
  return statuses.includes('corrected') ? 'corrected' : 'withdrawn'
}

export function draftIsStale(
  findings: readonly { id: string; status: string }[],
  findingIds: readonly string[],
): boolean {
  const open = new Set(findings.filter((f) => f.status === 'open').map((f) => f.id))
  return findingIds.some((id) => !open.has(id))
}

export function draftOrderOf(input: CasePlanInput): CasePlanOrder | null {
  return input.orders.find((o) => o.row.status === 'draft') ?? null
}

export function stepOf(order: CasePlanOrder, kind: StepRow['kind']) {
  return order.steps.find((s) => s.kind === kind) ?? null
}

export function gateBlocks(order: CasePlanOrder): MotionBlock[] {
  return order.gate.open ? [] : order.gate.blocks
}

export function filingLead(order: CasePlanOrder): CivilDate | null {
  const lead = gateBlocks(order).find((b) => typeof b !== 'string')
  return lead === undefined ? null : lead.filingLeadUntil
}

export function runningAnswers(order: CasePlanOrder, today: CivilDate) {
  return order.answerDues
    .filter((a) => a.answeredOn === null && a.due.due >= today)
    .sort((a, b) => compareCivil(a.due.due, b.due.due))
}

export function soonestAnswer(input: CasePlanInput) {
  return liveOrders(input)
    .flatMap((o) => runningAnswers(o, input.today))
    .sort((a, b) => compareCivil(a.due.due, b.due.due))[0]
}

export function violationStanding(input: CasePlanInput): boolean {
  return input.staff.row.stateCategory === 'open' && input.offers.includes('resolve')
}

export function orderStanding(input: CasePlanInput): boolean {
  return input.offers.includes('court_by_order')
}

export function courtStanding(input: CasePlanInput): boolean {
  return input.staff.row.stateCategory === 'active' && !input.offers.includes('record_order')
}
