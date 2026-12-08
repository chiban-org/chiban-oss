import { NO_FIXED_DATE } from '@/features/clocks/clockDue'
import { dueNext } from '@/features/clocks/clockSummary'
import type { ClockExplanation } from '@/features/clocks/explainClock'
import type { ApplicationStatus } from '@/features/lifecycle/caseStatus'
import { daysLeftPhrase } from '@/lib/dayCount'
import { formatCivilDate } from '@/lib/formatDate'
import type { NowStep, PlanActor } from './planTypes'

type DueClocks = Parameters<typeof duePhrase>[0]

interface Names {
  board: string | null
  responsible: string | null
}

const NO_NAMES: Names = { board: null, responsible: null }

function actorLabel(actor: PlanActor, names: Names): string {
  if (actor === 'town') return names.responsible === null ? 'Town' : `Town (${names.responsible})`
  if (actor === 'board') return names.board ?? 'The board'
  if (actor === 'applicant') return 'Applicant'
  if (actor === 'reviewers') return 'Reviewers'
  return 'Inspector'
}

function outcomeOf(status: ApplicationStatus): string {
  const label = status.label.toLowerCase()
  if (status.category === 'closed_approved') return `This permit is ${label}.`
  if (status.category === 'closed_denied') return `This application was ${label}.`
  return `This application is ${label}.`
}

export function planSentence(
  status: ApplicationStatus,
  now: Pick<NowStep, 'actor' | 'task'> | null,
  names: Names = NO_NAMES,
  clocks: DueClocks = [],
): string {
  if (status.terminal) return outcomeOf(status)
  const due = duePhrase(clocks)
  const waiting =
    now === null
      ? 'Nothing is waiting on anyone.'
      : `Waiting on: ${actorLabel(now.actor, names)}. ${now.task}.`
  return due === null ? waiting : `${waiting} ${due}`
}

export const DRAFT_SENTENCE = 'Waiting on the applicant to submit.'

type Clock = Pick<ClockExplanation, 'status' | 'daysRemaining' | 'ruleLabel' | 'currentDue'>

export function duePhrase(clocks: readonly Clock[]): string | null {
  const clock = dueNext(clocks)
  if (clock === null) return null
  if (clock.currentDue === null || clock.daysRemaining === null) {
    return `${clock.ruleLabel}: ${NO_FIXED_DATE}.`
  }
  const left = daysLeftPhrase(clock.daysRemaining)
  return `${clock.ruleLabel}: ${formatCivilDate(clock.currentDue.value)}, ${left}.`
}
