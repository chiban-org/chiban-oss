import type { CasePlanCitation, CasePlanHearing } from '@/features/citations/citationPlan'
import { formatCivilDate } from '@/lib/formatDate'
import { type CivilDate, daysBetween } from '@/types/civilDate'
import type { CasePlanInput } from './workPlanInput'
import { type Step, town } from './workPlanNoOrder'
import type { CaseAction, CaseDue } from './workPlanTypes'

type Due = Pick<CaseDue, 'key' | 'label'>

function dueOn(due: Due, date: string, today: CivilDate): CaseDue {
  return { ...due, date: date as CivilDate, daysLeft: daysBetween(today, date as CivilDate) }
}

function hearingUsable(hearing: CasePlanHearing | null): hearing is CasePlanHearing {
  return hearing !== null && hearing.status === 'scheduled' && hearing.meetingStatus !== 'cancelled'
}

function hearingStep(plan: CasePlanCitation, citationId: string, today: CivilDate): Step {
  const { hearing } = plan
  if (!hearingUsable(hearing)) {
    return town('citation.schedule', 'Schedule the citation hearing', {
      kind: 'schedule_citation_hearing',
      citationId,
    })
  }
  if (hearing.noticeSentOn === null) {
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
    const board = plan.boardName ?? 'board'
    return town(
      'citation.hearing',
      `Hold the hearing at the ${board} meeting on ${formatCivilDate(hearing.meetingDate)}`,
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

function finalOrderStep(
  input: CasePlanInput,
  plan: CasePlanCitation,
  citationId: string,
): Step | null {
  const today = input.today
  const order = plan.finalOrder
  if (order === null) return null
  if (order.noticeSentOn === null) {
    return town('citation.final_notice', 'Send the notice of the final order', {
      kind: 'record_final_order_notice',
      finalOrderId: order.id,
    })
  }
  const fineId = unpaidFineOf(input, citationId)
  if (fineId !== null) {
    return town('citation.fine_payment', 'Record the fine payment', {
      kind: 'record_fine_payment',
      fineId,
    })
  }
  if (order.remedyDueOn !== null && order.remedyResult === null && order.remedyDueOn < today) {
    return town('citation.remedy', 'Record whether the violation was remedied', {
      kind: 'record_remedy_result',
      finalOrderId: order.id,
    })
  }
  return town('citation.resolve', 'Resolve the case', { kind: 'move', to: 'resolved' })
}

export function citationStep(input: CasePlanInput): Step | null {
  const plan = input.citation
  const citation = plan?.citation ?? null
  if (plan == null || citation === null) return null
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
      return hearingStep(plan, citation.id, input.today)
    case 'final_order':
      return finalOrderStep(input, plan, citation.id)
    case 'paid':
    case 'withdrawn':
      return null
  }
}

export function citationDue(input: CasePlanInput): CaseDue | null {
  const plan = input.citation
  const citation = plan?.citation ?? null
  if (plan == null || citation === null) return null
  const today = input.today
  if (citation.status === 'issued') {
    return dueOn(
      { key: 'citation_response', label: 'Response due' },
      citation.responseDue.due,
      today,
    )
  }
  const hearing = plan.hearing
  if (
    citation.status === 'hearing_requested' &&
    hearingUsable(hearing) &&
    hearing.noticeSentOn === null
  ) {
    return dueOn(
      { key: 'citation_hearing_notice', label: 'Hearing notice due' },
      hearing.noticeDue.due,
      today,
    )
  }
  const order = plan.finalOrder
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

export function citationRemedies(input: CasePlanInput): CaseAction[] {
  const plan = input.citation
  if (plan == null || !plan.offered) return []
  const status = plan.citation?.status
  return status === 'issued' || status === 'hearing_requested' ? [] : [{ kind: 'issue_citation' }]
}
