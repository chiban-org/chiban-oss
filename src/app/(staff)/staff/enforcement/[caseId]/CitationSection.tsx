import type { CitationRow, FinalOrderRow } from '@/db/schema'
import { citationFineLines } from '@/features/citations/citationPdf'
import type { CasePlanCitation, CasePlanHearing } from '@/features/citations/citationPlan'
import {
  CITATION_SERVICE_METHOD_LABELS,
  CITATION_STATUS_LABELS,
  FINAL_NOTICE_METHOD_LABELS,
  FINAL_ORDER_KIND_LABELS,
} from '@/features/citations/labels'
import type { CaseDetail } from '@/features/enforcement/caseDetail'
import { actionKey, type CaseAction } from '@/features/enforcement/workPlanTypes'
import { formatCivilDate } from '@/lib/formatDate'
import { formatCents } from '@/lib/money'
import {
  CitationAppealForm,
  CitationResponseForm,
  FinalOrderNoticeForm,
  IssueCitationForm,
  RemedyResultForm,
  WithdrawCitationForm,
} from './CitationForms'
import {
  CitationHearingNoticeForm,
  RecordCitationHearingForm,
  ScheduleCitationHearingForm,
} from './CitationHearingForms'
import type { Can } from './can'
import { Section } from './Section'

const variant = 'outline'

function serviceLine(c: CitationRow): string {
  const method = CITATION_SERVICE_METHOD_LABELS[c.serviceMethod]
  if (c.serviceMethod === 'adult_on_premises') {
    return `Served: ${method}. The person cited was not on the premises.`
  }
  if (c.serviceMethod === 'posting')
    return `Served: ${method}. Earlier attempts: ${c.postingAttempts ?? ''}`
  return `Served: ${method}.`
}

function CitationFacts({ c }: { c: CitationRow }) {
  return (
    <>
      <p className="font-medium">{`Citation ${c.number}. ${CITATION_STATUS_LABELS[c.status]}.`}</p>
      <p>{`${c.ordinanceSection}, ${c.fineLabel}.`}</p>
      {citationFineLines(c).map((line) => (
        <p key={line}>{line}</p>
      ))}
      <p>{`Response due ${formatCivilDate(c.responseDue.due)}.`}</p>
      <p>{serviceLine(c)}</p>
      <p>{`Copy delivered for the town to ${c.deliveredToOfficialName} on ${formatCivilDate(c.deliveredToOfficialOn)}.`}</p>
    </>
  )
}

function hearingLine(h: CasePlanHearing, board: string): string {
  const when = `Hearing at the ${board} meeting on ${formatCivilDate(h.meetingDate)}.`
  if (h.meetingStatus === 'cancelled') return `${when} The meeting was cancelled.`
  const notice =
    h.noticeSentOn === null
      ? `Notice due by ${formatCivilDate(h.noticeDue.due)}.`
      : `Notice sent ${formatCivilDate(h.noticeSentOn)}.`
  return `${when} ${notice}`
}

export function appealLine(o: FinalOrderRow): string {
  if (o.appealWaived || o.appealDue === null) return 'Appeal waived'
  const filed = o.appealFiledOn === null ? '' : `. Appeal filed ${formatCivilDate(o.appealFiledOn)}`
  return `Court appeal window ends ${formatCivilDate(o.appealDue.due)}${filed}`
}

function FinalOrderFacts({ o, can }: { o: FinalOrderRow; can: Can }) {
  return (
    <>
      <p className="font-medium">{`Final order entered ${formatCivilDate(o.enteredOn)}. ${FINAL_ORDER_KIND_LABELS[o.kind]}.`}</p>
      {o.fineCents === null ? null : <p>{`Fine ordered: ${formatCents(o.fineCents)}.`}</p>}
      {o.remedyText === null || o.remedyDueOn === null ? null : (
        <p>{`Remedy: ${o.remedyText} Due ${formatCivilDate(o.remedyDueOn)}.`}</p>
      )}
      <p>{appealLine(o)}</p>
      {o.noticeSentOn === null || o.noticeMethod === null ? null : (
        <p>{`Notice sent ${formatCivilDate(o.noticeSentOn)} by ${FINAL_NOTICE_METHOD_LABELS[o.noticeMethod].toLowerCase()}.`}</p>
      )}
      {can.manage && !o.appealWaived && o.appealFiledOn === null ? (
        <details>
          <summary className="cursor-pointer font-medium">Record a court appeal</summary>
          <CitationAppealForm finalOrderId={o.id} />
        </details>
      ) : null}
    </>
  )
}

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

function FormFor({
  action,
  detail,
  plan,
}: {
  action: CitationCaseAction
  detail: CaseDetail
  plan: CasePlanCitation
}) {
  switch (action.kind) {
    case 'issue_citation':
      return <IssueCitationForm detail={detail} plan={plan} variant={variant} />
    case 'record_citation_response':
      return <CitationResponseForm citationId={action.citationId} variant={variant} />
    case 'schedule_citation_hearing':
      return (
        <ScheduleCitationHearingForm citationId={action.citationId} plan={plan} variant={variant} />
      )
    case 'record_citation_hearing_notice':
      return <CitationHearingNoticeForm hearingId={action.hearingId} variant={variant} />
    case 'record_citation_hearing':
      return <RecordCitationHearingForm hearingId={action.hearingId} variant={variant} />
    case 'record_final_order_notice':
      return <FinalOrderNoticeForm finalOrderId={action.finalOrderId} variant={variant} />
    case 'record_remedy_result':
      return <RemedyResultForm finalOrderId={action.finalOrderId} variant={variant} />
  }
}

export function citationActions(plan: CasePlanCitation): CitationCaseAction[] {
  const c = plan.citation
  const h = plan.hearing
  const o = plan.finalOrder
  const open = c !== null && (c.status === 'issued' || c.status === 'hearing_requested')
  return [
    ...(plan.offered && !open ? [{ kind: 'issue_citation' } as const] : []),
    ...(c !== null && (c.status === 'issued' || o?.kind === 'default_no_response')
      ? [{ kind: 'record_citation_response', citationId: c.id } as const]
      : []),
    ...(c?.status === 'hearing_requested' && (h === null || h.meetingStatus === 'cancelled')
      ? [{ kind: 'schedule_citation_hearing', citationId: c.id } as const]
      : []),
    ...(h !== null && h.status === 'scheduled' && h.noticeSentOn === null
      ? [{ kind: 'record_citation_hearing_notice', hearingId: h.id } as const]
      : []),
    ...(h !== null && h.status === 'scheduled' && h.meetingStatus === 'scheduled'
      ? [{ kind: 'record_citation_hearing', hearingId: h.id } as const]
      : []),
    ...(o !== null && o.noticeSentOn === null
      ? [{ kind: 'record_final_order_notice', finalOrderId: o.id } as const]
      : []),
    ...(o?.remedyDueOn != null && o.remedyResult === null
      ? [{ kind: 'record_remedy_result', finalOrderId: o.id } as const]
      : []),
  ]
}

export function CitationSection({
  detail,
  can,
  hosted,
}: {
  detail: CaseDetail
  can: Can
  hosted: ReadonlySet<string>
}) {
  const plan = detail.citation
  if (plan === null) return null
  const c = plan.citation
  const open = c !== null && (c.status === 'issued' || c.status === 'hearing_requested')
  const forms = can.manage ? citationActions(plan).filter((a) => !hosted.has(actionKey(a))) : []
  return (
    <Section id="citations" title="Citation">
      {c === null ? <p>No citation has been issued on this case.</p> : <CitationFacts c={c} />}
      {plan.hearing === null ? null : <p>{hearingLine(plan.hearing, plan.boardName ?? 'board')}</p>}
      {plan.finalOrder === null ? null : <FinalOrderFacts o={plan.finalOrder} can={can} />}
      {forms.map((action) => (
        <details key={actionKey(action)}>
          <summary className="cursor-pointer font-medium">{FORM_TITLES[action.kind]}</summary>
          <FormFor action={action} detail={detail} plan={plan} />
        </details>
      ))}
      {can.manage && open ? (
        <details>
          <summary className="cursor-pointer font-medium">Withdraw the citation</summary>
          <WithdrawCitationForm citationId={c.id} />
        </details>
      ) : null}
    </Section>
  )
}

const FORM_TITLES: Readonly<Record<CitationCaseAction['kind'], string>> = {
  issue_citation: 'Issue a citation',
  record_citation_response: 'Record a payment or hearing request',
  schedule_citation_hearing: 'Schedule the hearing',
  record_citation_hearing_notice: 'Record the hearing notice',
  record_citation_hearing: 'Record the hearing',
  record_final_order_notice: 'Record the notice of the final order',
  record_remedy_result: 'Record whether the violation was remedied',
}

export { FormFor as CitationActionForm }
