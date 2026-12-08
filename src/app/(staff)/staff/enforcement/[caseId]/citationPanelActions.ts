import type { CaseCitationView } from '@/features/citations/citationPlan'
import { isOpenStage } from '@/features/citations/citationStage'
import type { CaseAction } from '@/features/enforcement/workPlanTypes'

export type CitationCaseAction = Extract<
  CaseAction,
  {
    kind:
      | 'issue_citation'
      | 'record_citation_response'
      | 'schedule_citation_hearing'
      | 'record_citation_hearing_notice'
      | 'record_citation_hearing'
      | 'record_final_order_notice'
      | 'record_remedy_result'
  }
>

export function awaitingResponse(view: CaseCitationView): boolean {
  return isOpenStage(view.stage)
}

function appealOpen(view: CaseCitationView, today: string): boolean {
  const o = view.finalOrder
  return o?.appealDue != null && o.appealFiledOn === null && o.appealDue.due >= today
}

export function citationActionsFor(view: CaseCitationView): CitationCaseAction[] {
  const { citation: c, hearing: h, finalOrder: o } = view
  const actions: CitationCaseAction[] = []
  if (view.stage === 'awaiting_response' || o?.kind === 'default_no_response') {
    actions.push({ kind: 'record_citation_response', citationId: c.id })
  }
  if (view.stage === 'awaiting_hearing') {
    actions.push({ kind: 'schedule_citation_hearing', citationId: c.id })
  }
  if (h !== null && h.status === 'scheduled' && (h.noticeSentOn === null || h.noticeStale)) {
    actions.push({ kind: 'record_citation_hearing_notice', hearingId: h.id })
  }
  if (h !== null && h.status === 'scheduled' && h.meetingStatus === 'scheduled') {
    actions.push({ kind: 'record_citation_hearing', hearingId: h.id })
  }
  if (o !== null && o.noticeSentOn === null) {
    actions.push({ kind: 'record_final_order_notice', finalOrderId: o.id })
  }
  if (o?.remedyDueOn != null && o.remedyResult === null) {
    actions.push({ kind: 'record_remedy_result', finalOrderId: o.id })
  }
  return actions
}

export function hasOpenStep(view: CaseCitationView, today: string): boolean {
  if (view.stage === 'withdrawn' || view.stage === 'paid') return false
  return awaitingResponse(view) || citationActionsFor(view).length > 0 || appealOpen(view, today)
}
