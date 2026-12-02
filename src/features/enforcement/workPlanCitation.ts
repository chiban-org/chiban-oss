import type { CaseCitationView, CasePlanHearing } from '@/features/citations/citationPlan'
import { formatCivilDate } from '@/lib/formatDate'
import { type CivilDate, daysBetween } from '@/types/civilDate'
import type { CasePlanInput } from './workPlanInput'
import { type Step, town } from './workPlanNoOrder'
import type { CaseAction, CaseDue } from './workPlanTypes'

type Due = Pick<CaseDue, 'key' | 'label'>

const NO_DATE = '9999-12-31'
const RESOLVE_KEY = 'citation.resolve'

function dueOn(due: Due, date: string, today: CivilDate): CaseDue {
  return { ...due, date: date as CivilDate, daysLeft: daysBetween(today, date as CivilDate) }
}

function hearingUsable(hearing: CasePlanHearing | null): hearing is CasePlanHearing {
  return hearing !== null && hearing.status === 'scheduled' && hearing.meetingStatus !== 'cancelled'
}

function hearingStep(view: CaseCitationView, boardName: string, today: CivilDate): Step {
  const { hearing } = view
  const citationId = view.citation.id
  if (!hearingUsable(hearing)) {
    return town('citation.schedule', 'Schedule the citation hearing', {
      kind: 'schedule_citation_hearing',
      citationId,
    })
  }
  if (hearing.noticeSentOn === null || hearing.noticeStale === true) {
    return town('citation.notice', 'Send the hearing notice', {
      kind: 'record_citation_hearing_notice',
      hearingId: hearing.id,
    })
  }
  if (hearing.noticeSentOn > hearing.noticeDue.due) {
    return town(
      'citation.move',
      'Move the hearing to a later meeting, because the notice went out late',
      { kind: 'schedule_citation_hearing', citationId },
    )
  }
  if (today < hearing.meetingDate) {
    return town(
      'citation.hearing',
      `Hold the hearing at the ${boardName} meeting on ${formatCivilDate(hearing.meetingDate)}`,
      null,
    )
  }
  return town('citation.record_hearing', 'Record the hearing', {
    kind: 'record_citation_hearing',
    hearingId: hearing.id,
  })
}

function unpaidFineOf(input: CasePlanInput, citationId: string): string | null {
  const owed = input.fines.find((f) => f.row.citationId === citationId && f.dueCents > 0)
  return owed?.row.id ?? null
}

function finalOrderStep(input: CasePlanInput, view: CaseCitationView): Step | null {
  const order = view.finalOrder
  if (order === null) return null
  if (order.noticeSentOn === null) {
    return town('citation.final_notice', 'Send the notice of the final order', {
      kind: 'record_final_order_notice',
      finalOrderId: order.id,
    })
  }
  const fineId = unpaidFineOf(input, view.citation.id)
  if (fineId !== null) {
    return town('citation.fine_payment', 'Record the fine payment', {
      kind: 'record_fine_payment',
      fineId,
    })
  }
  if (
    order.remedyDueOn !== null &&
    order.remedyResult === null &&
    order.remedyDueOn < input.today
  ) {
    return town('citation.remedy', 'Record whether the violation was remedied', {
      kind: 'record_remedy_result',
      finalOrderId: order.id,
    })
  }
  return town(RESOLVE_KEY, 'Resolve the case', { kind: 'move', to: 'resolved' })
}

function stepFor(input: CasePlanInput, view: CaseCitationView, boardName: string): Step | null {
  const { citation } = view
  switch (citation.status) {
    case 'issued':
      return {
        key: 'citation.response',
        task: 'Pay the fine or ask for a hearing',
        ask: 'Pay the fine or ask for a hearing',
        actor: 'respondent',
        actorName: citation.violatorName,
        note: null,
        action: null,
      }
    case 'hearing_requested':
      return hearingStep(view, boardName, input.today)
    case 'final_order':
      return finalOrderStep(input, view)
    case 'paid':
    case 'withdrawn':
      return null
  }
}

function dueFor(view: CaseCitationView, today: CivilDate): CaseDue | null {
  const { citation, hearing, finalOrder: order } = view
  if (citation.status === 'issued') {
    return dueOn(
      { key: 'citation_response', label: 'Response due' },
      citation.responseDue.due,
      today,
    )
  }
  if (
    citation.status === 'hearing_requested' &&
    hearingUsable(hearing) &&
    (hearing.noticeSentOn === null || hearing.noticeStale === true)
  ) {
    return dueOn(
      { key: 'citation_hearing_notice', label: 'Hearing notice due' },
      hearing.noticeDue.due,
      today,
    )
  }
  if (citation.status !== 'final_order' || order === null || order.noticeSentOn === null)
    return null
  if (order.appealDue !== null && order.appealFiledOn === null && order.appealDue.due >= today) {
    return dueOn(
      { key: 'citation_appeal', label: 'Court appeal window ends' },
      order.appealDue.due,
      today,
    )
  }
  if (order.remedyDueOn !== null && order.remedyResult === null && order.remedyDueOn >= today) {
    return dueOn({ key: 'citation_remedy', label: 'Remedy due' }, order.remedyDueOn, today)
  }
  return null
}

function liveViews(input: CasePlanInput): CaseCitationView[] {
  return (input.citation?.citations ?? []).filter((v) => v.citation.status !== 'withdrawn')
}

function earliest(dues: readonly (CaseDue | null)[]): CaseDue | null {
  return dues.reduce<CaseDue | null>(
    (best, due) => (due !== null && (best === null || due.date < best.date) ? due : best),
    null,
  )
}

export function citationStep(input: CasePlanInput): Step | null {
  const boardName = input.citation?.boardName ?? 'board'
  const planned = liveViews(input).flatMap((view) => {
    const step = stepFor(input, view, boardName)
    return step === null ? [] : [{ step, date: dueFor(view, input.today)?.date ?? NO_DATE }]
  })
  const running = planned.filter((p) => p.step.key !== RESOLVE_KEY)
  const byDate = (running.length > 0 ? running : planned).sort((a, b) =>
    a.date.localeCompare(b.date),
  )
  return (byDate.find((p) => p.step.action !== null) ?? byDate[0])?.step ?? null
}

export function citationDue(input: CasePlanInput): CaseDue | null {
  return earliest(liveViews(input).map((view) => dueFor(view, input.today)))
}

export function citationRemedies(input: CasePlanInput): CaseAction[] {
  const plan = input.citation
  if (plan == null || !plan.offered) return []
  const open = plan.citations.some(
    (v) => v.citation.status === 'issued' || v.citation.status === 'hearing_requested',
  )
  return open ? [] : [{ kind: 'issue_citation' }]
}
