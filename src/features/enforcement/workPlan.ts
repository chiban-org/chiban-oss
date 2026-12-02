import type { EnforcementStatus } from '@/db/schema'
import { CASE_TRANSITIONS, noViolationAllowed } from '@/features/enforcement/caseTransitions'
import { functionBoardLabel } from '@/features/packs/vocabulary'
import { daysLeftPhrase } from '@/lib/dayCount'
import { formatCivilDate } from '@/lib/formatDate'
import { type CivilDate, daysBetween } from '@/types/civilDate'
import { citationDue, citationRemedies } from './workPlanCitation'
import { cureDue, remedyActions } from './workPlanCure'
import {
  type CasePlanExtras,
  type CasePlanInput,
  type CasePlanOrder,
  liveOrder,
  soonestAnswer,
  stepOf,
} from './workPlanInput'
import { holdActive, holdReleaseStep } from './workPlanNoOrder'
import { requirementGroups } from './workPlanRequirements'
import { currentStep, type Step } from './workPlanSteps'
import type { CaseDue, CaseMove, CaseNowStep, CaseWorkPlan } from './workPlanTypes'

export type { CasePlanExtras, CasePlanInput, CasePlanOrder }

const OUTCOMES: ReadonlyMap<EnforcementStatus, string> = new Map([
  ['closed', 'This case is closed.'],
  ['no_violation', 'No violation was found.'],
])

const MOVES: readonly CaseMove[] = ['investigating', 'no_violation', 'resolved', 'closed']
const ENDINGS: readonly EnforcementStatus[] = ['resolved', 'closed']
const DUE_STATUSES: readonly EnforcementStatus[] = ['order_issued', 'in_court']

function dueAt(key: CaseDue['key'], label: string, date: string, today: CivilDate): CaseDue {
  return { key, label, date: date as CivilDate, daysLeft: daysBetween(today, date as CivilDate) }
}

function appealDue(input: CasePlanInput): CaseDue | null {
  const dates = input.orders
    .map((o) => o.appealDue?.due ?? null)
    .filter((d): d is CivilDate => d !== null && d >= input.today)
    .sort()
  const soonest = dates[0]
  if (soonest === undefined) return null
  return dueAt('judgment_appeal', 'Appeal of the judgment due', soonest, input.today)
}

function correctiveDue(order: CasePlanOrder | null, today: CivilDate): CaseDue | null {
  if (order === null || stepOf(order, 'judgment') !== null) return null
  const deadline = order.row.correctiveDeadline
  return deadline === null
    ? null
    : dueAt('corrective_action', 'Corrective action due', deadline, today)
}

export function caseDue(input: CasePlanInput): CaseDue | null {
  if (input.stay.stayed) return null
  if (input.staff.row.status === 'violation_found') return citationDue(input) ?? cureDue(input)
  if (!DUE_STATUSES.includes(input.staff.row.status)) return null
  const citation = citationDue(input)
  if (citation !== null) return citation
  const order = liveOrder(input)
  const answer = soonestAnswer(input)
  if (answer !== undefined) return dueAt('answer', 'Answer due', answer.due.due, input.today)
  return appealDue(input) ?? correctiveDue(order, input.today)
}

export function duePhrase(due: CaseDue): string {
  return `${due.label} ${formatCivilDate(due.date)}, ${daysLeftPhrase(due.daysLeft)}.`
}

export function actorLabel(step: Step, responsible: string | null): string {
  switch (step.actor) {
    case 'town':
      return responsible === null ? 'Town' : `Town (${responsible})`
    case 'respondent':
      return step.actorName === null ? 'Respondent' : `Respondent (${step.actorName})`
    case 'appeals':
      return functionBoardLabel('appeals')
    case 'court':
      return 'Court'
    case 'counsel':
      return 'Town counsel'
  }
}

function sentenceOf(
  status: EnforcementStatus,
  step: Step | null,
  due: CaseDue | null,
  responsible: string | null,
): string {
  const outcome = OUTCOMES.get(status)
  if (outcome !== undefined) return outcome
  const waiting =
    step === null
      ? 'Nothing is waiting on anyone.'
      : `Waiting on: ${actorLabel(step, responsible)}. ${step.ask}.`
  return due === null ? waiting : `${waiting} ${duePhrase(due)}`
}

function allowed(step: Step | null, extras: CasePlanExtras): Step | null {
  if (step?.action == null || extras.abilities.has(step.action.kind)) return step
  return { ...step, action: null, note: 'Your role cannot take this step.' }
}

function nowOf(step: Step | null, input: CasePlanInput): CaseNowStep | null {
  if (step === null) return null
  const warnings = input.banner === null ? [] : [{ key: 'stay', text: input.banner }]
  return { ...step, warnings }
}

function movesOf(input: CasePlanInput, now: CaseNowStep | null, extras: CasePlanExtras) {
  if (!extras.abilities.has('move')) return []
  const inCard = now?.action?.kind === 'move' ? now.action.to : null
  const status = input.staff.row.status
  const statuses = input.findings.map((f) => f.status)
  return CASE_TRANSITIONS[status].filter(
    (to): to is CaseMove =>
      (MOVES as readonly string[]).includes(to) &&
      to !== inCard &&
      !(holdActive(input) && ENDINGS.includes(to)) &&
      (to !== 'no_violation' || noViolationAllowed(status, statuses)),
  )
}

const HELD_NOTE = 'Release the development hold before resolving or closing the case.'

function heldNote(input: CasePlanInput, now: CaseNowStep | null, extras: CasePlanExtras) {
  if (!holdActive(input) || !extras.abilities.has('move') || now?.key === 'hold.release') {
    return null
  }
  const endings = CASE_TRANSITIONS[input.staff.row.status].filter((to) => ENDINGS.includes(to))
  return endings.length > 0 ? HELD_NOTE : null
}

function holdFirst(step: Step | null, input: CasePlanInput): Step | null {
  if (!holdActive(input)) return step
  const closes = step === null || (step.action?.kind === 'move' && step.action.to === 'closed')
  return closes && CASE_TRANSITIONS[input.staff.row.status].includes('closed')
    ? holdReleaseStep('closing')
    : step
}

export function planCaseWork(input: CasePlanInput, extras: CasePlanExtras): CaseWorkPlan {
  const status = input.staff.row.status
  const step = holdFirst(currentStep(input), input)
  const due = caseDue(input)
  const now = nowOf(allowed(step, extras), input)
  return {
    status,
    stayed: input.stay.stayed,
    sentence: sentenceOf(status, step, due, extras.responsible),
    now,
    due,
    remedies: [...remedyActions(input), ...citationRemedies(input)].filter((a) =>
      extras.abilities.has(a.kind),
    ),
    groups: requirementGroups(input),
    moves: movesOf(input, now, extras),
    heldNote: heldNote(input, now, extras),
  }
}
